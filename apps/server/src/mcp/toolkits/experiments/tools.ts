import { EXPERIMENT_KINDS, ExperimentMetric } from "@fihriya/contracts/experiment";
import { OrchestratorMcpFailure } from "@fihriya/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as Compute from "../../../experiments/Compute.ts";
import * as Experiments from "../../../experiments/Experiments.ts";
import * as ModelConnections from "../../../experiments/ModelConnections.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const Text = Schema.optional(Schema.String.check(Schema.isMaxLength(4_000)));

const ExperimentsTool = Tool.make("experiments", {
  description:
    "For projects that are a Fihriya paper: plan and run experiments (model evaluation, mathematics, simulation, data analysis) on this computer, Docker, Modal, Daytona, Hugging Face Jobs, boat.dev or the researcher's cluster. The orchestrator and every agent of the team may use it. list: the experiments, the places with their GPUs, and the connected models. propose: writes a plan (give `id` to change one) and returns its folder; write the code there. The researcher approves the plan, its place, time and number of runs in the Experiments tab; end your turn or go on with other work until then, and never claim it is approved. run: starts an approved experiment in the background; say in `note` what is new. wait: up to 45 seconds for the run to end; call it again while it runs. read: the plan, every run with its metrics and files, and the end of the newest log (`run` picks another). stop: ends the run. The command runs in the experiment's folder, writes its files to $RESULTS_DIR and its numbers to $RESULTS_DIR/metrics.json as one flat JSON object. Report every run, not only the best.",
  parameters: Schema.Struct({
    action: Schema.Literals(["list", "propose", "run", "wait", "read", "stop"]),
    id: Schema.optional(Schema.String.annotate({ description: "Such as E001." })),
    run: Schema.optional(Schema.String.annotate({ description: "Such as 002, for read." })),
    note: Text,
    title: Text,
    kind: Schema.optional(Schema.Literals(EXPERIMENT_KINDS)),
    question: Text,
    method: Text,
    command: Text,
    metrics: Schema.optional(Schema.Array(ExperimentMetric)),
    success: Schema.optional(
      Schema.String.annotate({
        description: "Which result answers the question, decided before the first run.",
      }),
    ),
    compute: Schema.optional(
      Schema.String.annotate({ description: "A place from list. The default is local." }),
    ),
    gpu: Schema.optional(Schema.NullOr(Schema.String)),
    minutes: Schema.optional(
      Schema.Int.annotate({ description: "Longest time for one run. The default is 30." }),
    ),
    image: Schema.optional(Schema.NullOr(Schema.String)),
    models: Schema.optional(
      Schema.Array(Schema.String).annotate({ description: "Connected models it calls, by id." }),
    ),
  }),
  success: Schema.Struct({
    result: Schema.String.annotate({ description: "JSON." }),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Experiments.Experiments,
    Compute.Compute,
    ModelConnections.ModelConnections,
  ],
})
  .annotate(Tool.Title, "Experiments")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const ExperimentsToolkit = Toolkit.make(ExperimentsTool);
