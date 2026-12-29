import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { WorkflowRun, WorkflowStep } from "@t3tools/contracts/workflow";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ResearchPapers from "../../../research/ResearchPapers.ts";
import * as Workflows from "../../../workflows/Workflows.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";
import * as ResearchHandlers from "./handlers.ts";
import { ResearchToolkit } from "./tools.ts";

const run = { runId: "run-1", status: "running", detail: null } as WorkflowRun;
const authorStep = {
  name: "author/R001",
  kind: "agent",
  status: "running",
  threadId: "author-thread",
  result: null,
} as WorkflowStep;

const DONE = {
  file: "paper/paper.md",
  page: null,
  quote: "old",
  note: "Done already",
  boxes: [],
  createdAt: "",
  resolved: true,
};
const LEFT = {
  remarks: '1. library/files/a.pdf, page 3: "a bold claim"\n   Check this',
  history: ["now The researcher edited x"],
};

/** Calls the tool from `threadId`, with one run once the team started. */
const callFrom = (threadId: string, input: { action: string; request?: string }, active: boolean) =>
  Effect.gen(function* () {
    const did: Array<string> = [];
    let runs = active ? [run] : [];
    const layer = McpToolAccess.HandlersLayer.layer(ResearchHandlers.layer).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          NodeCrypto.layer,
          McpToolAccessTestkit.liveThreadsLayer,
          Layer.succeed(McpInvocationContext.McpInvocationContext, {
            environmentId: EnvironmentId.make("environment:paper"),
            requestNamespace: threadId,
            thread: {
              threadId: ThreadId.make(threadId),
              providerSessionId: "session",
              providerInstanceId: ProviderInstanceId.make("codex"),
            },
            client: undefined,
            capabilities: new Set(["orchestration" as const]),
            issuedAt: 0,
          }),
          Layer.succeed(Workflows.Workflows, {
            ...Workflows.disabled,
            list: () => Effect.succeed(runs),
            get: () => Effect.succeed({ run, steps: [authorStep], references: [], questions: [] }),
            cancel: (id) => Effect.sync(() => void did.push(`cancel ${id}`)),
          }),
          // Leading the team starts it and reads what the researcher left.
          Layer.succeed(ResearchPapers.ResearchPapers, {
            remarks: () =>
              Effect.succeed([
                {
                  id: "1",
                  file: "library/files/a.pdf",
                  page: 3,
                  quote: "a  bold\nclaim",
                  note: "Check this",
                  boxes: [],
                  createdAt: "",
                  resolved: false,
                },
                { ...DONE, id: "2" },
              ]),
            history: () =>
              Effect.succeed([{ commit: "c", at: "now", subject: "The researcher edited x" }]),
            start: ({ projectId, request }: { projectId: string; request: string }) =>
              Effect.sync(() => {
                did.push(`start ${projectId}: ${request}`);
                runs = [run];
                return { runId: "run-1" };
              }),
          } as unknown as ResearchPapers.ResearchPapers["Service"]),
        ),
      ),
    );
    const result = yield* Effect.gen(function* () {
      const toolkit = yield* ResearchToolkit;
      return yield* toolkit.handle("paper_team", input as never).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );
    }).pipe(Effect.provide(layer));
    return { did, result };
  });

it.effect("the paper's chat starts its team and sees what it does", () =>
  Effect.gen(function* () {
    const idle = yield* callFrom("chat", { action: "status" }, false);
    expect(idle.result).toEqual({ status: "idle", steps: [], ...LEFT });
    const started = yield* callFrom("chat", { action: "start", request: "Write it" }, false);
    expect(started.did[0]).toMatch(/^start .+: Write it$/);
    expect(started.result).toEqual({
      status: "running",
      steps: [{ name: "author/R001", status: "running", threadId: "author-thread" }],
      ...LEFT,
    });
  }),
);

it.effect("a member of the team cannot stop its own run", () =>
  Effect.gen(function* () {
    const { did, result } = yield* callFrom("author-thread", { action: "stop" }, true);
    expect(did).toEqual([]);
    expect(result).toMatchObject({ code: "invalid_request" });
    expect((yield* callFrom("chat", { action: "stop" }, true)).did).toEqual(["cancel run-1"]);
  }),
);
