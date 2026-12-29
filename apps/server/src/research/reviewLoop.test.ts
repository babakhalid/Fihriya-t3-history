import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ResearchPaper } from "@t3tools/contracts/research";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { type AgentResult, WorkflowAgents } from "../workflows/WorkflowAgents.ts";
import * as WorkflowEngine from "../workflows/WorkflowEngine.ts";
import { unavailable, WorkflowForge } from "../workflows/WorkflowForge.ts";
import * as Workflows from "../workflows/Workflows.ts";
import * as PaperRepository from "./PaperRepository.ts";
import { reviewLoop } from "./reviewLoop.ts";
import { REVIEW_LOOP } from "./reviewLoopName.ts";

const model = (name: string): ModelSelection => ({
  instanceId: ProviderInstanceId.make(name),
  model: `${name}-model`,
});
const paper: ResearchPaper = {
  version: 1,
  title: "A test paper",
  question: "Does the loop hold?",
  team: { author: model("writer"), reviewer: model("checker"), librarian: model("finder") },
};

type Started = Parameters<WorkflowAgents["Service"]["start"]>[0];

const layerPapers = PaperRepository.layer.pipe(
  Layer.provideMerge(GitVcsDriver.layer.pipe(Layer.provide(VcsProcess.layer))),
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "fihriya-config-" })),
  Layer.provideMerge(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
);

it.live("a paper goes through two rounds, each recorded and committed, until it is accepted", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const papers = yield* PaperRepository.PaperRepository;
    const git = yield* GitVcsDriver.GitVcsDriver;
    const run = (cwd: string, ...args: ReadonlyArray<string>) =>
      git.execute({ operation: "test", cwd, args }).pipe(Effect.map((result) => result.stdout));

    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "fihriya-paper-" });
    const [cwd, remote] = [path.join(root, "paper"), path.join(root, "remote.git")];
    yield* fileSystem.makeDirectory(cwd);
    yield* run(root, "init", "--bare", remote);
    yield* run(cwd, "init", "--initial-branch=main");
    yield* run(cwd, "config", "user.email", "test@example.com");
    yield* run(cwd, "config", "user.name", "Test");
    yield* papers.scaffold(cwd, paper);
    yield* run(cwd, "remote", "add", "origin", remote);
    assert.deepStrictEqual(Option.getOrNull(yield* papers.read(cwd)), paper);

    // The researcher marks a passage while other work in the folder is unfinished.
    const remark = {
      id: "r1",
      file: "library/files/a.pdf",
      page: 2,
      quote: "eleven studies",
      note: "Count them again",
      boxes: [[0.1, 0.2, 0.3, 0.01] as const],
      createdAt: "2026-12-27T00:00:00.000Z",
      resolved: false,
    };
    yield* fileSystem.writeFileString(path.join(cwd, "evidence/half.md"), "unfinished");
    yield* papers.changeRemarks(cwd, (remarks) => [...remarks, remark]);
    yield* papers.commitFile(cwd, "record/remarks.json", "The researcher remarked");
    assert.deepStrictEqual(yield* papers.remarks(cwd), [remark]);
    assert.include(yield* run(cwd, "status", "--porcelain"), "?? evidence/half.md");
    yield* fileSystem.remove(path.join(cwd, "evidence/half.md"));
    yield* fileSystem.writeFileString(path.join(cwd, "paper/paper.md"), "My own words");
    yield* papers.commitFile(cwd, "paper/paper.md", "The researcher edited paper/paper.md");
    yield* papers.commitFile(cwd, "paper/paper.md", "Nothing new makes no version");
    const [edited] = yield* papers.history(cwd);
    assert.strictEqual(edited?.subject, "The researcher edited paper/paper.md");
    assert.isTrue(edited!.manuscript);
    assert.strictEqual(yield* papers.version(cwd, edited!.commit), "My own words");

    const started: Started[] = [];
    const librarianStarted = yield* Deferred.make<void>();
    const agents = WorkflowAgents.of({
      start: (input) =>
        Effect.sync(() => {
          started.push(input);
          return { threadId: input.thread ?? `thread-${started.length}`, turnId: input.key };
        }),
      result: (turn) =>
        Effect.gen(function* () {
          const [role, round] = turn.turnId.split("/").slice(1);
          if (role === "author") {
            yield* fileSystem.writeFileString(path.join(cwd, "paper/paper.md"), `Draft ${round}`);
          }
          // The first author turn ends only once the librarian works too: they must run together.
          if (role === "librarian") yield* Deferred.succeed(librarianStarted, undefined);
          if (role === "author") yield* Deferred.await(librarianStarted);
          const output =
            role === "reviewer"
              ? {
                  verdict: round === "R001" ? "revise" : "pass",
                  summary: `Checked ${round}`,
                  findings:
                    round === "R001"
                      ? [{ severity: "major", where: "Method", problem: "Unclear", fix: "Say how" }]
                      : [],
                }
              : role === "author"
                ? { summary: `Wrote ${round}`, needs: [] }
                : { summary: "Searched", unavailable: [] };
          const result: AgentResult = { ending: "completed", detail: "", reply: "", output };
          return result;
        }).pipe(Effect.orDie),
      interrupt: () => Effect.succeed("stopped" as const),
    });

    const engine = WorkflowEngine.layer([reviewLoop(papers)]).pipe(
      Layer.provide(Layer.succeed(WorkflowAgents, agents)),
      Layer.provide(Layer.succeed(WorkflowForge, unavailable)),
      Layer.provide(SqlitePersistence.layerMemory),
      Layer.provide(NodeCrypto.layer),
    );
    yield* Effect.gen(function* () {
      const workflows = yield* Workflows.Workflows;
      const projectId = ProjectId.make("project-1");
      const { runId } = yield* workflows.start(
        REVIEW_LOOP,
        {
          projectId,
          cwd,
          title: paper.title,
          question: paper.question,
          team: paper.team,
          request: "",
        },
        { idempotencyKey: "one" },
      );
      const decide = Effect.fnUntraced(function* (round: string, choice: string, reason?: string) {
        const name = `decision/${round}`;
        yield* workflows.waitFor(runId, (state) => state.detail === name);
        yield* workflows.answer(runId, name, { choice, ...(reason ? { reason } : {}) });
      });
      yield* decide("R001", "Revise", "Shorten the method");
      yield* decide("R002", "Accept");
      const done = yield* workflows.waitFor(runId, (state) => state.endedAt !== null);
      assert.strictEqual(done.status, "completed");
      assert.deepStrictEqual(done.tags, ["paper:project-1"]);

      // A round for the librarian alone: nobody else works and nothing waits for a decision.
      const alone = yield* workflows.start(
        REVIEW_LOOP,
        {
          projectId,
          cwd,
          title: paper.title,
          question: paper.question,
          team: paper.team,
          request: "",
          tasks: { librarian: "Find the trials since 2020" },
          underReview: ["library/files/mine.pdf"],
        },
        { idempotencyKey: "two" },
      );
      const ended = yield* workflows.waitFor(alone.runId, (state) => state.endedAt !== null);
      assert.strictEqual(ended.status, "completed");
    }).pipe(Effect.provide(engine), Effect.scoped);

    const steps = started.map((turn) => turn.key.split("/").slice(1, 3).join("/"));
    assert.deepStrictEqual(steps.toSorted(), [
      "author/R001",
      "author/R002",
      "librarian/R001",
      "librarian/R003",
      "reviewer/R001",
      "reviewer/R002",
    ]);
    const turn = (step: string) => started.find((entry) => entry.key.includes(step))!;
    assert.strictEqual(turn("author/R001").model?.instanceId, "writer");
    assert.strictEqual(turn("reviewer/R001").launch?.workspace?.type, "worktree");
    assert.isDefined(turn("author/R002").thread, "the author keeps its thread");
    assert.isUndefined(turn("reviewer/R002").thread, "the reviewer starts fresh");
    for (const role of ["author/R001", "librarian/R001", "reviewer/R001"]) {
      assert.include(turn(role).prompt, "Count them again");
    }
    assert.include(turn("author/R002").prompt, "Say how");
    assert.include(turn("author/R002").prompt, "Shorten the method");
    assert.include(turn("librarian/R003").prompt, "Your task: Find the trials since 2020");
    // Its full path, since the reviewer's copy of the paper has no library files.
    assert.include(turn("librarian/R003").prompt, `${cwd}/library/files/mine.pdf`);

    const record = yield* fileSystem.readFileString(path.join(cwd, "record/R001.md"));
    assert.include(record, "**Verdict:** Revise");
    assert.include(record, "Revise\n\n> Shorten the method");
    yield* run(cwd, "checkout", "--", ".");
    assert.strictEqual(yield* papers.nextRound(cwd), 3);
    assert.strictEqual(yield* run(cwd, "status", "--porcelain"), "");
    const history = yield* run(cwd, "log", "origin/main", "--format=%s", "--reverse");
    assert.deepStrictEqual(history.trim().split("\n"), [
      "Start the paper",
      "The researcher remarked",
      "The researcher edited paper/paper.md",
      "R001: Wrote R001",
      "R001: review, revise",
      "R001: Revise",
      "R002: Wrote R002",
      "R002: review, pass",
      "R002: Accept",
    ]);
  }).pipe(Effect.provide(layerPapers), Effect.scoped),
);
