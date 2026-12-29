import { OrchestratorMcpFailure } from "@fihriya/contracts/orchestratorMcp";
import { ResearchTasks } from "@fihriya/contracts/research";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ResearchPapers from "../../../research/ResearchPapers.ts";
import * as Workflows from "../../../workflows/Workflows.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const PaperTeamTool = Tool.make("paper_team", {
  description:
    "For projects that are a Fihriya paper (a `fihriya.json` at the root). The chat you are in leads the paper's team: an author who writes, a librarian who finds sources, and a reviewer who checks independently, in rounds, in the background. Hand research and writing to them instead of doing it yourself. start: begins a round; `request` briefs the whole team, or `tasks` briefs only the agents it names, and only those work. The agents do not see this chat, so make each brief complete. status: what each one does, its `threadId`, the latest review, an open decision, the researcher's open remarks on the manuscript and PDFs, and the latest changes, including what the researcher edited. The researcher cannot write to the agents: steer one that is working with `fihriya_thread_send`. resume: a paused run tries its failed step again. stop: ends the run, only when the researcher asks. A round ends with a decision only the researcher can make, in the Team tab: summarise the review for them, never decide or claim to have decided. Do not poll: after starting, tell the researcher what the team will do and end your turn.",
  parameters: Schema.Struct({
    action: Schema.Literals(["status", "start", "resume", "stop"]),
    request: Schema.optional(Schema.String.check(Schema.isMaxLength(20_000))),
    tasks: Schema.optional(ResearchTasks),
  }),
  success: Schema.Struct({
    status: Schema.String.annotate({
      description: "idle, running, waiting, paused, completed, failed or cancelled",
    }),
    detail: Schema.optional(Schema.String),
    steps: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        status: Schema.String,
        threadId: Schema.optional(Schema.String),
        result: Schema.optional(Schema.String),
      }),
    ),
    decision: Schema.optional(Schema.String),
    remarks: Schema.optional(
      Schema.String.annotate({
        description: "The researcher's open remarks on the paper and PDFs.",
      }),
    ),
    history: Schema.Array(
      Schema.String.annotate({ description: "The latest versions of the paper, newest first." }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ResearchPapers.ResearchPapers,
    Workflows.Workflows,
  ],
})
  .annotate(Tool.Title, "Paper team")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const ResearchToolkit = Toolkit.make(PaperTeamTool);
