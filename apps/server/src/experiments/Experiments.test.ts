import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ExperimentPlan } from "@fihriya/contracts/experiment";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as PaperRepository from "../research/PaperRepository.ts";
import * as Compute from "./Compute.ts";
import * as Experiments from "./Experiments.ts";
import * as ModelConnections from "./ModelConnections.ts";

const projectId = ProjectId.make("project-1");
const plan: ExperimentPlan = {
  title: "Count",
  kind: "mathematics",
  question: "How many?",
  method: "Count them.",
  command:
    'echo counting; echo \'{"count": 3, "label": "x"}\' > "$RESULTS_DIR/metrics.json"; exit ${CODE:-0}',
  metrics: [{ name: "count", better: "higher" }],
  success: "It is 3.",
  compute: "local",
  gpu: null,
  minutes: 1,
  image: null,
  models: [],
};

/** Runs against real files and a real shell. Only the project, Git and the places are stand-ins. */
const withExperiments = <A, E>(
  use: (
    experiments: Experiments.Experiments["Service"],
    cwd: string,
  ) => Effect.Effect<A, E, FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "experiments-" });
    const layer = Experiments.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ProjectService.ProjectService, {
            getById: () => Effect.succeedSome({ workspaceRoot: cwd }),
          } as unknown as ProjectService.ProjectService["Service"]),
          Layer.succeed(PaperRepository.PaperRepository, {
            read: () => Effect.succeedSome({}),
            commitFile: () => Effect.void,
            history: () => Effect.succeed([{ commit: "abc" }]),
          } as unknown as PaperRepository.PaperRepository["Service"]),
          Layer.succeed(ModelConnections.ModelConnections, {
            list: Effect.succeed([]),
            access: () => Effect.succeed({ models: [], env: {} }),
          } as unknown as ModelConnections.ModelConnections["Service"]),
          Layer.succeed(Compute.Compute, {
            list: Effect.succeed([{ id: "local", name: "Here", ready: true }]),
            launch: (job: Compute.ComputeJob) =>
              Effect.succeed({
                command: "sh",
                args: ["-c", job.command],
                env: { PATH: "/usr/bin:/bin", RESULTS_DIR: job.results },
              }),
          } as unknown as Compute.Compute["Service"]),
          ServerConfig.layerTest(cwd, { prefix: "experiments-home-" }),
        ),
      ),
    );
    return yield* Effect.gen(function* () {
      return yield* use(yield* Experiments.Experiments, cwd);
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const approve = (experiments: Experiments.Experiments["Service"], id: string, runs = 1) =>
  experiments.approve({
    projectId,
    id,
    command: plan.command,
    compute: "local",
    gpu: null,
    minutes: 1,
    runs,
  });

it.effect("runs only what was approved, and keeps the numbers", () =>
  withExperiments((experiments, cwd) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const id = yield* experiments.propose({ projectId, plan });
      const ref = { projectId, id };
      expect(id).toBe("E001");
      expect(yield* fileSystem.readFileString(`${cwd}/AGENTS.md`)).toContain("## Experiments");
      const refused = yield* experiments.run({ ...ref, note: "" }).pipe(Effect.flip);
      expect(refused.message).toContain("not approved");

      yield* approve(experiments, id);
      expect(yield* experiments.run({ ...ref, note: "first" })).toBe("001");
      yield* experiments.settled(ref, 20);
      const [done] = yield* experiments.list(projectId);
      expect(done!.approval).toMatchObject({ runs: 1, used: 1 });
      expect(done!.runs[0]).toMatchObject({
        status: "completed",
        note: "first",
        commit: "abc",
        metrics: { count: 3 },
        files: ["experiments/E001/runs/001/results/metrics.json"],
      });
      expect(yield* experiments.log({ ...ref, run: "001" })).toBe("counting\n");
      expect((yield* experiments.run({ ...ref, note: "" }).pipe(Effect.flip)).message).toContain(
        "are used",
      );
    }),
  ),
);

it.live("asks again when the command changes, and can stop a run with its children", () =>
  withExperiments((experiments) =>
    Effect.gen(function* () {
      const id = yield* experiments.propose({ projectId, plan });
      const ref = { projectId, id };
      yield* approve(experiments, id, 5);
      const command = "echo started; sleep 60; echo never";
      yield* experiments.propose({ projectId, id, plan: { ...plan, command } });
      expect((yield* experiments.list(projectId))[0]!.approval).toBeNull();
      // The researcher approves the plan they saw, not the one that replaced it.
      expect((yield* approve(experiments, id).pipe(Effect.flip)).message).toContain("changed");

      yield* experiments.approve({
        ...ref,
        command,
        compute: "local",
        gpu: null,
        minutes: 1,
        runs: 2,
      });
      yield* experiments.run({ ...ref, note: "" });
      expect((yield* experiments.run({ ...ref, note: "" }).pipe(Effect.flip)).message).toContain(
        "already running",
      );
      yield* experiments
        .log({ ...ref, run: "001" })
        .pipe(Effect.repeat({ until: (text) => text === "started\n" }));
      yield* experiments.stop(ref);
      yield* experiments.settled(ref, 20);
      const [stopped] = yield* experiments.list(projectId);
      expect(stopped!.runs[0]!.status).toBe("stopped");
      expect(yield* experiments.log({ ...ref, run: "001" })).toBe("started\n");
    }),
  ),
);
