// Experiments of a paper, the places they can run on, and the models a researcher connects.
import * as Schema from "effect/Schema";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

const Line = TrimmedNonEmptyString.check(Schema.isMaxLength(300));
const Text = TrimmedNonEmptyString.check(Schema.isMaxLength(4_000));

export const EXPERIMENT_KINDS = [
  "model-evaluation",
  "mathematics",
  "simulation",
  "data-analysis",
  "other",
] as const;

/** A place to run: a built-in one, or `ssh:` and the name of a connected machine. */
export const ComputeId = Schema.String.check(
  Schema.isPattern(/^(local|docker|modal|daytona|hf-jobs|boat|ssh:[a-z0-9][a-z0-9-]{0,39})$/),
);
export type ComputeId = typeof ComputeId.Type;

export const ExperimentId = Schema.String.check(Schema.isPattern(/^E\d{3}$/));
export const ExperimentRunId = Schema.String.check(Schema.isPattern(/^\d{3}$/));

export const ExperimentMetric = Schema.Struct({
  name: Line,
  better: Schema.Literals(["higher", "lower", "neither"]),
  unit: Schema.optional(Schema.String.check(Schema.isMaxLength(40))),
});

/** What will run and why. An agent writes it, and the researcher approves it. */
export const ExperimentPlan = Schema.Struct({
  title: Line,
  kind: Schema.Literals(EXPERIMENT_KINDS),
  /** What the experiment should answer. */
  question: Text,
  /** How it answers that, in a few sentences. */
  method: Text,
  /** The shell command, run in the experiment's folder. */
  command: Text,
  metrics: Schema.Array(ExperimentMetric).check(Schema.isMaxLength(20)),
  /** Which result would answer the question, said before the first run. */
  success: Text,
  compute: ComputeId,
  /** A GPU as the place names it, such as `A100` or `H100:2`. */
  gpu: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9!+:-]{1,40}$/))),
  /** Longest time for one run. */
  minutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_440 })),
  /** Container image, for the places that use one. */
  image: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][\w./:@-]{0,199}$/))),
  /** Connected models it calls, by id. */
  models: Schema.Array(Line).check(Schema.isMaxLength(20)),
});
export type ExperimentPlan = typeof ExperimentPlan.Type;

export const ExperimentRun = Schema.Struct({
  id: ExperimentRunId,
  status: Schema.Literals(["running", "completed", "failed", "stopped", "interrupted"]),
  compute: ComputeId,
  gpu: Schema.NullOr(Schema.String),
  command: Schema.String,
  /** What was tried this time. */
  note: Schema.String,
  /** The version of the paper's folder that ran. */
  commit: Schema.NullOr(Schema.String),
  startedAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
  exitCode: Schema.NullOr(Schema.Number),
  /** Why it did not complete. */
  detail: Schema.NullOr(Schema.String),
  metrics: Schema.Record(Schema.String, Schema.Number),
  /** Files it made, as paths in the paper's folder. */
  files: Schema.Array(Schema.String),
});
export type ExperimentRun = typeof ExperimentRun.Type;

/** What the researcher allowed. Another place, command or time needs a new approval. */
export const ExperimentApproval = Schema.Struct({
  runs: Schema.Int,
  used: Schema.Int,
  at: Schema.String,
});
export type ExperimentApproval = typeof ExperimentApproval.Type;

export const Experiment = Schema.Struct({
  id: ExperimentId,
  plan: ExperimentPlan,
  /** Null while the plan waits for the researcher. */
  approval: Schema.NullOr(ExperimentApproval),
  /** Why the researcher did not approve this plan. */
  declined: Schema.NullOr(Schema.String),
  /** Newest first. Every run is kept, also the ones that failed. */
  runs: Schema.Array(ExperimentRun),
});
export type Experiment = typeof Experiment.Type;

export const ExperimentsInput = Schema.Struct({ projectId: ProjectId });
export const ExperimentsResult = Schema.Struct({ experiments: Schema.Array(Experiment) });

const experimentRef = { projectId: ProjectId, id: ExperimentId };
export const ExperimentRefInput = Schema.Struct(experimentRef);
export const ExperimentLogInput = Schema.Struct({ ...experimentRef, run: ExperimentRunId });
export const ExperimentLogResult = Schema.Struct({ log: Schema.String });
export const ExperimentApproveInput = Schema.Struct({
  ...experimentRef,
  /** The plan as the researcher saw it, so that a change made meanwhile is not approved unseen. */
  command: Schema.String,
  compute: ComputeId,
  gpu: ExperimentPlan.fields.gpu,
  minutes: ExperimentPlan.fields.minutes,
  runs: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
});
export const ExperimentDeclineInput = Schema.Struct({
  ...experimentRef,
  reason: Schema.String.check(Schema.isMaxLength(2_000)),
});

export const ComputeTarget = Schema.Struct({
  id: ComputeId,
  name: Schema.String,
  ready: Schema.Boolean,
  /** What it is, or what is missing. */
  detail: Schema.String,
  /** GPUs it can give, as examples of what to write in a plan. Empty when it has none. */
  gpus: Schema.Array(Schema.String),
  /** Whether running there can cost money. */
  paid: Schema.Boolean,
  /** Whether it can be disconnected here. */
  connected: Schema.Boolean,
});
export type ComputeTarget = typeof ComputeTarget.Type;
export const ComputeListInput = Schema.Struct({});
export const ComputeListResult = Schema.Struct({ targets: Schema.Array(ComputeTarget) });

const Secret = TrimmedNonEmptyString.check(Schema.isMaxLength(4_000));
/** No spaces and no leading dash, so nothing here can become an option of `ssh`. */
const SshHost = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][\w.@-]{0,199}$/));
export const ComputeConnectInput = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("modal"), tokenId: Secret, tokenSecret: Secret }),
  Schema.Struct({ kind: Schema.Literals(["daytona", "hf-jobs", "boat"]), apiKey: Secret }),
  Schema.Struct({
    kind: Schema.Literal("ssh"),
    name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/)),
    host: SshHost,
    /** Commands before every run, such as `module load cuda`. */
    setup: Schema.String.check(Schema.isMaxLength(4_000)),
    /** Options for Slurm's `srun`, or null to run on the machine itself. */
    slurm: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[\w\s=:.,/@+-]{0,500}$/))),
  }),
]);
export type ComputeConnectInput = typeof ComputeConnectInput.Type;
export const ComputeDisconnectInput = Schema.Struct({ id: ComputeId });

export const MODEL_SOURCES = ["huggingface", "lmstudio", "ollama", "openai"] as const;
export const ModelSource = Schema.Literals(MODEL_SOURCES);
export type ModelSource = typeof ModelSource.Type;

const ModelAddress = Schema.String.check(Schema.isPattern(/^https?:\/\/[^\s]{1,500}$/));
export const FoundModel = Schema.Struct({
  id: Line,
  /** Tokens it can read, when the server says so. */
  context: Schema.NullOr(Schema.Number),
  /** Whether it can use tools, which every agent needs. Null when unknown. */
  tools: Schema.NullOr(Schema.Boolean),
});
export type FoundModel = typeof FoundModel.Type;
export const ModelConnection = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/)),
  source: ModelSource,
  name: Line,
  baseUrl: ModelAddress,
  models: Schema.Array(FoundModel),
});
export type ModelConnection = typeof ModelConnection.Type;
export const ModelConnectionsInput = Schema.Struct({});
export const ModelConnectionsResult = Schema.Struct({
  connections: Schema.Array(ModelConnection),
});
export const ModelFindInput = Schema.Struct({
  source: ModelSource,
  baseUrl: ModelAddress,
  /** Absent to use the key that is already saved for this address. */
  apiKey: Schema.optional(Secret),
});
export const ModelFindResult = Schema.Struct({ models: Schema.Array(FoundModel) });
export const ModelConnectInput = Schema.Struct({
  source: ModelSource,
  name: Line,
  baseUrl: ModelAddress,
  apiKey: Schema.optional(Secret),
  models: Schema.Array(FoundModel).check(Schema.isMinLength(1), Schema.isMaxLength(50)),
});
export type ModelConnectInput = typeof ModelConnectInput.Type;
export const ModelDisconnectInput = Schema.Struct({ id: Schema.String });
