// The experiments of a paper: a plan an agent proposes, the researcher's approval, and its runs.
// The plan, code, log and results are files in the paper's folder. The approval is kept outside it,
// where the agents do not write.
import type { ProjectId } from "@fihriya/contracts/baseSchemas";
import {
  type Experiment,
  ExperimentPlan,
  ExperimentRun,
  type ComputeId,
} from "@fihriya/contracts/experiment";
import { ResearchError } from "@fihriya/contracts/research";
import { writeFileStringAtomically } from "@fihriya/shared/atomicWrite";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FiberMap from "effect/FiberMap";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ServerConfig from "../config.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as PaperRepository from "../research/PaperRepository.ts";
import * as Compute from "./Compute.ts";
import {
  approvedTerms,
  EXPERIMENT_RULES,
  EXPERIMENT_RULES_HEADING,
  EXPERIMENTS_FOLDER,
  nextExperiment,
  nextRun,
  parseMetrics,
  toJson,
} from "./experimentFiles.ts";
import * as ModelConnections from "./ModelConnections.ts";

const LOG_MAX_BYTES = 20_000_000;
const LOG_SHOWN = 200_000;
const FILES_MAX = 200;
/** GitHub refuses files over 100 MB, and a paper's history keeps every version. */
const KEPT_FILE_MAX_BYTES = 20_000_000;

const PlanJson = Schema.fromJsonString(ExperimentPlan);
const RunJson = Schema.fromJsonString(ExperimentRun);
const Approvals = Schema.Record(
  Schema.String,
  Schema.Struct({
    /** What was approved, or null for a plan that was declined. */
    terms: Schema.NullOr(Schema.String),
    runs: Schema.Number,
    used: Schema.Number,
    at: Schema.String,
    reason: Schema.String,
  }),
);
const ApprovalsJson = Schema.fromJsonString(Approvals);
const decodeApprovals = Schema.decodeEffect(ApprovalsJson);
const decodePlan = Schema.decodeEffect(PlanJson);
const decodeRun = Schema.decodeEffect(RunJson);
const encodeApprovals = Schema.encodeEffect(ApprovalsJson);
const encodePlan = Schema.encodeEffect(PlanJson);
const encodeRun = Schema.encodeEffect(RunJson);

const failWith = (message: string) =>
  Effect.mapError(
    (cause: { readonly message: string }) =>
      new ResearchError({ message: `${message} ${cause.message}` }),
  );
const refuse = (message: string) => Effect.fail(new ResearchError({ message }));
const pretty = (json: string) => `${JSON.stringify(JSON.parse(json), null, 2)}\n`;

interface Ref {
  readonly projectId: ProjectId;
  readonly id: string;
}

export class Experiments extends Context.Service<
  Experiments,
  {
    /** Newest first. */
    readonly list: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<Experiment>, ResearchError>;
    /** The end of a run's output. */
    readonly log: (input: Ref & { readonly run: string }) => Effect.Effect<string, ResearchError>;
    /** Writes a new plan, or changes one, and gives back its name. */
    readonly propose: (input: {
      readonly projectId: ProjectId;
      readonly id?: string | undefined;
      readonly plan: ExperimentPlan;
    }) => Effect.Effect<string, ResearchError>;
    readonly approve: (
      input: Ref & {
        readonly command: string;
        readonly compute: ComputeId;
        readonly gpu: string | null;
        readonly minutes: number;
        readonly runs: number;
      },
    ) => Effect.Effect<void, ResearchError>;
    readonly decline: (
      input: Ref & { readonly reason: string },
    ) => Effect.Effect<void, ResearchError>;
    /** Starts an approved experiment and gives back the name of the run, which goes on by itself. */
    readonly run: (input: Ref & { readonly note: string }) => Effect.Effect<string, ResearchError>;
    readonly stop: (input: Ref) => Effect.Effect<void, ResearchError>;
    /** Waits until the experiment is not running, or for this long. */
    readonly settled: (input: Ref, seconds: number) => Effect.Effect<void>;
  }
>()("fihriya/experiments/Experiments") {}

const make = Effect.gen(function* () {
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const papers = yield* PaperRepository.PaperRepository;
  const compute = yield* Compute.Compute;
  const connected = yield* ModelConnections.ModelConnections;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const running = yield* FiberMap.make<string>();
  // Approvals and run numbers are read, changed and written back.
  const oneAtATime = yield* Semaphore.make(1);
  const storage = Context.make(FileSystem.FileSystem, fileSystem).pipe(
    Context.add(Path.Path, path),
  );
  const approvalsFile = path.join(stateDir, "experiment-approvals.json");
  const keyOf = ({ projectId, id }: Ref) => `${projectId}/${id}`;
  const now = Effect.map(Clock.currentTimeMillis, (millis) =>
    DateTime.formatIso(DateTime.makeUnsafe(millis)),
  );

  const write = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provide(storage),
      failWith(`Could not write ${path.basename(filePath)}.`),
    );
  const readText = (file: string) =>
    fileSystem.exists(file).pipe(
      Effect.flatMap((exists) => (exists ? fileSystem.readFileString(file) : Effect.succeed(null))),
      failWith(`Could not read ${path.basename(file)}.`),
    );
  const names = (folder: string) =>
    fileSystem.readDirectory(folder).pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));

  const readApprovals = Effect.gen(function* () {
    const text = yield* readText(approvalsFile);
    return text === null
      ? {}
      : yield* decodeApprovals(text).pipe(failWith("Could not read the approvals."));
  });
  const setApproval = Effect.fnUntraced(function* (
    key: string,
    value: (typeof Approvals.Type)[string],
  ) {
    const next = { ...(yield* readApprovals), [key]: value };
    const json = yield* encodeApprovals(next).pipe(failWith("Could not save the approval."));
    yield* write(approvalsFile, `${json}\n`);
  });

  const open = Effect.fnUntraced(function* (projectId: ProjectId) {
    const project = yield* projects.getById(projectId).pipe(failWith("Could not open the paper."));
    if (Option.isNone(project)) return yield* refuse("This paper is gone.");
    const cwd = project.value.workspaceRoot;
    if (Option.isNone(yield* papers.read(cwd))) {
      return yield* refuse("This project is not a Fihriya paper.");
    }
    return cwd;
  });

  const folderOf = (cwd: string, id: string) => path.join(cwd, EXPERIMENTS_FOLDER, id);
  const readPlan = Effect.fnUntraced(function* (cwd: string, id: string) {
    const text = yield* readText(path.join(folderOf(cwd, id), "experiment.json"));
    if (text === null) return yield* refuse(`There is no experiment ${id}.`);
    return yield* decodePlan(text).pipe(failWith(`${id}/experiment.json is not a plan.`));
  });
  const savePlan = Effect.fnUntraced(function* (cwd: string, id: string, plan: ExperimentPlan) {
    const json = yield* encodePlan(plan).pipe(failWith("Could not save the plan."));
    yield* write(path.join(folderOf(cwd, id), "experiment.json"), pretty(json));
  });
  const saveRun = Effect.fnUntraced(function* (folder: string, run: ExperimentRun) {
    const json = yield* encodeRun(run).pipe(failWith("Could not save the run."));
    yield* write(path.join(folder, "run.json"), pretty(json));
  });

  const readRuns = Effect.fnUntraced(function* (cwd: string, ref: Ref) {
    const folder = path.join(folderOf(cwd, ref.id), "runs");
    const ids = (yield* names(folder)).filter((name) => /^\d{3}$/.test(name));
    const live = yield* FiberMap.has(running, keyOf(ref));
    const runs = yield* Effect.forEach(ids.toSorted().toReversed(), (id, index) =>
      readText(path.join(folder, id, "run.json")).pipe(
        Effect.flatMap((text) => decodeRun(text ?? "")),
        // Only the newest run can be at work. Any other was cut off when the app closed.
        Effect.map((run) =>
          run.status === "running" && !(live && index === 0)
            ? { ...run, status: "interrupted" as const, detail: "The app was closed meanwhile." }
            : run,
        ),
        Effect.option,
      ),
    );
    return runs.flatMap(Option.toArray);
  });

  /** Papers from before experiments existed get the rules the first time one is planned. */
  const teachRules = Effect.fnUntraced(function* (cwd: string) {
    const file = path.join(cwd, "AGENTS.md");
    const text = (yield* readText(file)) ?? "";
    if (text.includes(EXPERIMENT_RULES_HEADING)) return;
    yield* write(file, `${text.trimEnd()}\n\n${EXPERIMENT_RULES}`);
    yield* papers.commitFile(cwd, "AGENTS.md", "Explain experiments to the team");
  });

  /** The files a run made. Too large ones stay on this computer, out of the paper's history. */
  const collect = Effect.fnUntraced(function* (cwd: string, folder: string) {
    const results = path.join(folder, "results");
    const all = yield* fileSystem
      .readDirectory(results, { recursive: true })
      .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
    const files: Array<string> = [];
    const large: Array<string> = [];
    for (const name of all.toSorted()) {
      const info = yield* fileSystem.stat(path.join(results, name)).pipe(Effect.option);
      if (Option.isNone(info) || info.value.type !== "File") continue;
      files.push(path.relative(cwd, path.join(results, name)));
      if (Number(info.value.size) > KEPT_FILE_MAX_BYTES) large.push(`/results/${name}`);
    }
    if (large.length > 0) yield* write(path.join(folder, ".gitignore"), `${large.join("\n")}\n`);
    return files.slice(0, FILES_MAX);
  });

  /** Runs the program to its end, with everything it says in the log. */
  const carryOut = Effect.fnUntraced(function* (
    launch: Compute.ComputeLaunch,
    cwd: string,
    log: string,
  ) {
    const child = yield* spawner.spawn(
      ChildProcess.make(launch.command, launch.args, {
        cwd,
        env: launch.env,
        extendEnv: false,
        stdin: "ignore",
        // Long enough to give a rented computer back.
        forceKillAfter: "90 seconds",
      }),
    );
    let written = 0;
    yield* child.all.pipe(
      Stream.map((chunk) => {
        const left = Math.max(0, LOG_MAX_BYTES - written);
        written += chunk.length;
        return chunk.subarray(0, left);
      }),
      Stream.run(fileSystem.sink(log, { flag: "a" })),
    );
    return Number(yield* child.exitCode);
  }, Effect.scoped);

  const start = Effect.fnUntraced(function* (ref: Ref, note: string) {
    const cwd = yield* open(ref.projectId);
    const key = keyOf(ref);
    if (yield* FiberMap.has(running, key)) return yield* refuse(`${ref.id} is already running.`);
    const plan = yield* readPlan(cwd, ref.id);
    const approval = (yield* readApprovals)[key];
    if (approval?.terms !== approvedTerms(plan)) {
      return yield* refuse(
        `The researcher has not approved ${ref.id} as it is now. They do that in the Experiments tab.`,
      );
    }
    if (approval.used >= approval.runs) {
      return yield* refuse(
        `All ${approval.runs} approved runs of ${ref.id} are used. The researcher can approve more in the Experiments tab.`,
      );
    }
    const access = yield* connected.access(plan.models);
    const elsewhere = !["local", "docker"].includes(plan.compute);
    const here = access.models.find(({ base_url }) =>
      /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(base_url),
    );
    if (elsewhere && here !== undefined) {
      return yield* refuse(
        `${here.model} runs on this computer, which ${plan.compute} cannot reach. Run the experiment here, or use a model with an address on the internet.`,
      );
    }
    const inContainer = (address: string) =>
      plan.compute === "docker"
        ? address.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)/, "$1host.docker.internal")
        : address;

    const dir = folderOf(cwd, ref.id);
    const id = nextRun(yield* names(path.join(dir, "runs")));
    const folder = path.join(dir, "runs", id);
    const results = path.join(folder, "results");
    const log = path.join(folder, "log.txt");
    yield* write(
      path.join(cwd, EXPERIMENTS_FOLDER, ".gitignore"),
      ".venv/\n__pycache__/\nnode_modules/\n",
    );
    yield* papers.commitFile(cwd, EXPERIMENTS_FOLDER, `${ref.id}: code of run ${id}`);
    const commit = (yield* papers.history(cwd))[0]?.commit ?? null;
    yield* fileSystem
      .makeDirectory(results, { recursive: true })
      .pipe(failWith("Could not make the folder of the run."));
    const job = {
      compute: plan.compute,
      name: `fihriya-${ref.projectId.replaceAll(/[^A-Za-z0-9]/g, "").slice(-12)}-${ref.id}-${id}`,
      dir,
      results,
      command: plan.command,
      gpu: plan.gpu,
      image: plan.image,
      minutes: plan.minutes,
      env: {
        ...access.env,
        FIHRIYA_MODELS: toJson(
          access.models.map((model) => ({ ...model, base_url: inContainer(model.base_url) })),
        ),
      },
    };
    const launch = yield* compute.launch(job);
    const run: ExperimentRun = {
      id,
      status: "running",
      compute: plan.compute,
      gpu: plan.gpu,
      command: plan.command,
      note,
      commit,
      startedAt: yield* now,
      endedAt: null,
      exitCode: null,
      detail: null,
      metrics: {},
      files: [],
    };
    yield* write(log, "");
    yield* saveRun(folder, run);
    yield* setApproval(key, { ...approval, used: approval.used + 1 });

    const finish = Effect.fnUntraced(function* (
      exit: Exit.Exit<Option.Option<number>, { readonly message: string }>,
    ) {
      const code = Exit.isSuccess(exit) ? Option.getOrNull(exit.value) : null;
      const metrics = parseMetrics(
        (yield* readText(path.join(results, "metrics.json")).pipe(
          Effect.orElseSucceed(() => ""),
        )) ?? "",
      );
      const ended =
        code === 0
          ? { status: "completed" as const, detail: null }
          : Exit.isFailure(exit) && Exit.hasInterrupts(exit)
            ? { status: "stopped" as const, detail: null }
            : Exit.isFailure(exit)
              ? { status: "failed" as const, detail: "The run could not start." }
              : code === null
                ? { status: "failed" as const, detail: `Stopped after ${plan.minutes} minutes.` }
                : { status: "failed" as const, detail: `The command ended with code ${code}.` };
      yield* saveRun(folder, {
        ...run,
        ...ended,
        exitCode: code,
        endedAt: yield* now,
        metrics,
        files: yield* collect(cwd, folder),
      });
      yield* papers.commitFile(cwd, EXPERIMENTS_FOLDER, `${ref.id}: run ${id} ${ended.status}`);
    });
    // Elsewhere the run is timed over there, where starting a machine does not count.
    const limit = elsewhere ? plan.minutes + 25 * 60 : plan.minutes;
    yield* FiberMap.run(
      running,
      key,
      carryOut(launch, dir, log).pipe(
        Effect.timeoutOption(`${limit} minutes`),
        Effect.onExit((exit) =>
          finish(exit).pipe(
            Effect.catch((error) =>
              Effect.logWarning(`Could not record ${ref.id}/${id}: ${error.message}`),
            ),
          ),
        ),
        Effect.ignore,
      ),
    );
    return id;
  });

  return Experiments.of({
    list: Effect.fn("Experiments.list")(function* (projectId) {
      const cwd = yield* open(projectId);
      const approvals = yield* readApprovals;
      const ids = (yield* names(path.join(cwd, EXPERIMENTS_FOLDER)))
        .filter((name) => /^E\d{3}$/.test(name))
        .toSorted()
        .toReversed();
      const found = yield* Effect.forEach(ids, (id) =>
        Effect.gen(function* () {
          const ref = { projectId, id };
          const plan = yield* readPlan(cwd, id);
          const saved = approvals[keyOf(ref)];
          const approved = saved?.terms === approvedTerms(plan);
          return {
            id: id as Experiment["id"],
            plan,
            approval: approved ? { runs: saved.runs, used: saved.used, at: saved.at } : null,
            declined: saved?.terms === null ? saved.reason : null,
            runs: yield* readRuns(cwd, ref),
          };
          // An agent may be in the middle of writing a plan.
        }).pipe(Effect.option),
      );
      return found.flatMap(Option.toArray);
    }),

    log: Effect.fn("Experiments.log")(function* ({ projectId, id, run }) {
      const cwd = yield* open(projectId);
      const text = yield* readText(path.join(folderOf(cwd, id), "runs", run, "log.txt"));
      return (text ?? "").slice(-LOG_SHOWN);
    }),

    propose: Effect.fn("Experiments.propose")(function* ({ projectId, id, plan }) {
      const cwd = yield* open(projectId);
      if (id !== undefined) {
        yield* readPlan(cwd, id);
        if (yield* FiberMap.has(running, keyOf({ projectId, id }))) {
          return yield* refuse(`${id} is running. Change its plan when it has ended.`);
        }
      }
      const known = (yield* connected.list).flatMap((connection) =>
        connection.models.map((model) => `${connection.id}/${model.id}`),
      );
      const unknown = plan.models.find((model) => !known.includes(model));
      if (unknown !== undefined) {
        return yield* refuse(
          `${unknown} is not connected. Connected models: ${known.join(", ") || "none"}.`,
        );
      }
      yield* teachRules(cwd);
      const name = id ?? nextExperiment(yield* names(path.join(cwd, EXPERIMENTS_FOLDER)));
      yield* savePlan(cwd, name, plan);
      const key = keyOf({ projectId, id: name });
      const saved = (yield* readApprovals)[key];
      // A plan that was declined waits again once it has changed.
      if (saved?.terms === null) {
        yield* setApproval(key, { ...saved, terms: "", reason: "" });
      }
      return name;
    }, oneAtATime.withPermits(1)),

    approve: Effect.fn("Experiments.approve")(function* ({ command, runs, ...input }) {
      const cwd = yield* open(input.projectId);
      const plan = yield* readPlan(cwd, input.id);
      if (plan.command !== command) {
        return yield* refuse("The plan changed while you were reading it. Look at it again.");
      }
      const target = (yield* compute.list).find(({ id }) => id === input.compute);
      if (target?.ready !== true) {
        return yield* refuse(`${target?.name ?? input.compute} is not ready.`);
      }
      const { compute: place, gpu, minutes } = input;
      const next = { ...plan, compute: place, gpu, minutes };
      yield* savePlan(cwd, input.id, next);
      yield* setApproval(keyOf(input), {
        terms: approvedTerms(next),
        runs,
        used: 0,
        at: yield* now,
        reason: "",
      });
    }, oneAtATime.withPermits(1)),

    decline: Effect.fn("Experiments.decline")(function* (input) {
      yield* readPlan(yield* open(input.projectId), input.id);
      yield* setApproval(keyOf(input), {
        terms: null,
        runs: 0,
        used: 0,
        at: yield* now,
        reason: input.reason.trim(),
      });
    }, oneAtATime.withPermits(1)),

    run: Effect.fn("Experiments.run")(
      ({ note, ...ref }) => start(ref, note),
      oneAtATime.withPermits(1),
    ),

    stop: Effect.fn("Experiments.stop")(function* (ref) {
      yield* open(ref.projectId);
      const found = yield* FiberMap.get(running, keyOf(ref));
      // Giving a rented computer back takes a while. Until then the experiment still counts as running.
      if (Option.isSome(found)) yield* Effect.forkDetach(Fiber.interrupt(found.value));
    }),

    settled: Effect.fn("Experiments.settled")(function* (ref, seconds) {
      const found = yield* FiberMap.get(running, keyOf(ref));
      if (Option.isNone(found)) return;
      yield* Fiber.await(found.value).pipe(Effect.timeoutOption(`${seconds} seconds`));
    }),
  });
});

export const layer = Layer.effect(Experiments, make);
