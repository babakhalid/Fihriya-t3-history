import type { ProjectId } from "@fihriya/contracts/baseSchemas";
import { type Experiment, ExperimentPlan } from "@fihriya/contracts/experiment";
import { OrchestratorMcpFailure } from "@fihriya/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as Tool from "effect/ai/Tool";

import * as Compute from "../../../experiments/Compute.ts";
import * as Experiments from "../../../experiments/Experiments.ts";
import * as ModelConnections from "../../../experiments/ModelConnections.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { ExperimentsToolkit } from "./tools.ts";

const decodePlan = Schema.decodeUnknownEffect(ExperimentPlan);

const LOG_CHARACTERS = 6_000;
const WAIT_SECONDS = 45;

type Input = Tool.Parameters<(typeof ExperimentsToolkit.tools)["experiments"]>;

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });
const refused = Effect.mapError((error: { readonly message: string }) => invalid(error.message));
const answer = (value: unknown) => ({ result: JSON.stringify(value) });

const paper = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "experiments");
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const shell = yield* threads.getThreadShell(thread.threadId).pipe(refused);
  if (shell?.projectId == null) return yield* invalid("This chat belongs to no project.");
  return shell.projectId;
});

const state = ({ approval, declined, runs }: Experiment) =>
  runs[0]?.status === "running"
    ? "running"
    : declined !== null
      ? `declined by the researcher${declined ? `: ${declined}` : ""}`
      : approval === null
        ? "waits for the researcher's approval"
        : `approved, ${approval.used} of ${approval.runs} runs used`;

const brief = (experiment: Experiment) => ({
  id: experiment.id,
  title: experiment.plan.title,
  state: state(experiment),
  compute: experiment.plan.compute,
  runs: experiment.runs.map(({ id, status, note, metrics }) => ({ id, status, note, metrics })),
});

const read = Effect.fn("experiments.read")(function* (projectId: ProjectId, input: Input) {
  const experiments = yield* Experiments.Experiments;
  const all = yield* experiments.list(projectId).pipe(refused);
  const found = all.find(({ id }) => id === input.id);
  if (found === undefined) return yield* invalid(`There is no experiment ${input.id ?? ""}.`);
  const run = input.run ?? found.runs[0]?.id;
  const known = found.runs.some(({ id }) => id === run);
  const log =
    run === undefined || !known
      ? ""
      : yield* experiments.log({ projectId, id: found.id, run }).pipe(refused);
  return answer({
    folder: `experiments/${found.id}`,
    state: state(found),
    plan: found.plan,
    runs: found.runs,
    ...(log ? { log: { run, end: log.slice(-LOG_CHARACTERS) } } : {}),
  });
});

const look = Effect.fn("experiments.look")(function* (input: Input) {
  const projectId = yield* paper;
  if (input.action === "read") return yield* read(projectId, input);
  if (input.action === "wait") {
    const experiments = yield* Experiments.Experiments;
    yield* experiments.settled({ projectId, id: input.id ?? "" }, WAIT_SECONDS);
    return yield* read(projectId, input);
  }
  const experiments = yield* (yield* Experiments.Experiments).list(projectId).pipe(refused);
  const places = yield* (yield* Compute.Compute).list.pipe(refused);
  const models = yield* (yield* ModelConnections.ModelConnections).list.pipe(refused);
  return answer({
    experiments: experiments.map(brief),
    places: places.map(({ id, name, ready, detail, gpus, paid }) => ({
      id,
      name,
      ready,
      detail,
      gpus,
      paid,
    })),
    models: models.flatMap((connection) =>
      connection.models.map(({ id, context }) => ({ id: `${connection.id}/${id}`, context })),
    ),
  });
});

const change = Effect.fn("experiments.change")(function* (input: Input) {
  const projectId = yield* paper;
  const experiments = yield* Experiments.Experiments;
  if (input.action === "propose") {
    const { action: _action, id, run: _run, note: _note, ...fields } = input;
    const plan = yield* decodePlan({
      kind: "other",
      metrics: [],
      compute: "local",
      gpu: null,
      minutes: 30,
      image: null,
      models: [],
      ...fields,
    }).pipe(refused);
    const name = yield* experiments.propose({ projectId, id, plan }).pipe(refused);
    return answer({
      id: name,
      folder: `experiments/${name}`,
      next: "Write the code in this folder. The researcher approves the plan in the Experiments tab; tell them what it does, where it runs and what it may cost.",
    });
  }
  if (input.id === undefined) return yield* invalid("Say which experiment, such as E001.");
  const ref = { projectId, id: input.id };
  if (input.action === "stop") {
    yield* experiments.stop(ref).pipe(refused);
    return answer({ stopped: input.id });
  }
  const run = yield* experiments.run({ ...ref, note: input.note?.trim() ?? "" }).pipe(refused);
  return answer({ id: input.id, run, next: "It runs in the background. Use wait or read." });
});

export const layer = McpToolAccess.toLayer(ExperimentsToolkit, {
  experiments: McpToolAccess.either(
    (input) => ["list", "read", "wait"].includes(input.action),
    McpToolAccess.reads(look),
    McpToolAccess.writes(change),
  ),
});
