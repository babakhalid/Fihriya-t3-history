import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { type ResearchTasks, researchRunTag } from "@t3tools/contracts/research";
import * as Effect from "effect/Effect";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import { openRemarks } from "../../../research/paperFiles.ts";
import * as ResearchPapers from "../../../research/ResearchPapers.ts";
import * as Workflows from "../../../workflows/Workflows.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { ResearchToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });
const refused = Effect.mapError((error: { readonly message: string }) => invalid(error.message));

/** The paper this chat belongs to, and the newest run of its team. */
const chat = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "paper_team");
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const shell = yield* threads.getThreadShell(thread.threadId).pipe(refused);
  const projectId = shell?.projectId;
  if (projectId == null) return yield* invalid("This chat belongs to no project.");
  const workflows = yield* Workflows.Workflows;
  const run = (yield* workflows
    .list({ tag: researchRunTag(projectId), limit: 1 })
    .pipe(refused))[0];
  const state = run === undefined ? undefined : yield* workflows.get(run.runId).pipe(refused);
  // The team's own agents see this tool too, and must not start or stop themselves.
  if (state?.steps.some((step) => step.threadId === thread.threadId)) {
    return yield* invalid("You are a member of the team. Only the researcher's chat leads it.");
  }
  return { projectId, state };
});

const report = Effect.fn("paper_team.report")(function* ({
  projectId,
  state,
}: Effect.Success<typeof chat>) {
  const papers = yield* ResearchPapers.ResearchPapers;
  const remarks = openRemarks(yield* papers.remarks(projectId).pipe(refused));
  const versions = yield* papers.history(projectId).pipe(refused);
  return {
    ...progress(state),
    ...(remarks ? { remarks } : {}),
    history: versions.slice(0, 10).map(({ at, subject }) => `${at} ${subject}`),
  };
});

const progress = (state: Effect.Success<typeof chat>["state"]) =>
  state === undefined
    ? { status: "idle", steps: [] }
    : {
        status: state.run.status,
        ...(state.run.detail ? { detail: state.run.detail } : {}),
        steps: state.steps
          .filter((step) => step.kind === "agent")
          .map((step) => ({
            name: step.name,
            status: step.status,
            ...(step.threadId === null ? {} : { threadId: step.threadId }),
            ...(step.result == null ? {} : { result: JSON.stringify(step.result) }),
          })),
        ...(state.questions[0] === undefined
          ? {}
          : { decision: "Waits for the researcher, who answers in the Team tab." }),
      };

const lead = Effect.fn("paper_team.lead")(function* (
  projectId: ProjectId,
  action: "start" | "resume" | "stop",
  request: string,
  tasks: ResearchTasks | undefined,
) {
  const workflows = yield* Workflows.Workflows;
  if (action === "start") {
    const papers = yield* ResearchPapers.ResearchPapers;
    yield* papers.start({ projectId, request, tasks }).pipe(refused);
    return;
  }
  const { state } = yield* chat;
  if (state === undefined) return yield* invalid("The team has not started yet.");
  yield* (
    action === "resume"
      ? workflows.resume(state.run.runId)
      : workflows.cancel(state.run.runId, "Stopped by the researcher")
  ).pipe(refused);
});

export const layer = McpToolAccess.toLayer(ResearchToolkit, {
  paper_team: McpToolAccess.either(
    (input) => input.action === "status",
    McpToolAccess.reads(() => chat.pipe(Effect.flatMap(report))),
    McpToolAccess.writes((input) =>
      Effect.gen(function* () {
        const { projectId } = yield* chat;
        // No name at all means the whole team, not nobody.
        const named = Object.values(input.tasks ?? {}).some(Boolean) ? input.tasks : undefined;
        if (input.action !== "status") {
          yield* lead(projectId, input.action, input.request?.trim() ?? "", named);
        }
        return yield* report(yield* chat);
      }),
    ),
  ),
});
