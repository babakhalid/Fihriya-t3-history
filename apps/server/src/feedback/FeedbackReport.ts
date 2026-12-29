import { AgentFeedbackKind, AgentFeedbackTrace } from "@fihriya/contracts/agentFeedback";
import { resolveFihriyaMcpToolId } from "@fihriya/shared/fihriyaMcpToolPresentation";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Code points, as the scrubber caps them, so a valid input stays a valid report after redaction.
const FeedbackText = Schema.String.check(Schema.isMaxCodePoints(300));

/** Turns the outline of a requested report covers at least. */
export const FEEDBACK_TRACE_TURNS = 5;

const reportFields = {
  kind: AgentFeedbackKind,
  subject: Schema.String.annotate({
    description: "Fihriya tool name, `fihriya` command, or `general`.",
  }),
  expected: FeedbackText,
  actual: FeedbackText,
  workaround: FeedbackText.annotate({ description: "What you did instead, or empty." }),
  // Annotate before the default: an annotation after it never reaches the JSON schema.
  userRequested: Schema.Boolean.annotate({ description: "The user asked for this report." }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
};

export const FeedbackInput = Schema.Struct({
  ...reportFields,
  turns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
    .annotate({
      description: "How many recent turns, counting this one, the problem spans.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
});

export const FeedbackTrace = AgentFeedbackTrace;
export type FeedbackTrace = AgentFeedbackTrace;

const storedFields = {
  id: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  source: Schema.Literals(["mcp", "cli"]),
  sent: Schema.Boolean,
};

export const FeedbackReport = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace),
});

export const automaticFeedbackNote = (sent: boolean) =>
  sent
    ? "Queued metadata for delivery, including kind and subject. The report text (expected, actual, workaround), threadId, id and createdAt stayed local. No conversation was sent."
    : "Saved locally. Nothing was sent.";

/** The local report and delivery status for automatic feedback. */
export const FeedbackSubmitResult = Schema.Struct({
  ...reportFields,
  ...storedFields,
  note: Schema.optionalKey(Schema.String),
  trace: Schema.NullOr(FeedbackTrace.mapFields(Struct.omit(["entries"]))),
});

export const FEEDBACK_AWAITING_APPROVAL_NOTE =
  "The user sees this report in a card and chooses there whether to send it and whether to include the conversation. Nothing is sent until they do, and you will not learn their choice. Do not wait for it or send it another way. Call again only if the user asks to change it; that shows a new card.";

/** What `fihriya_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE =
  "Agent feedback is off. Turn it on in Fihriya under Settings > Maintenance, then try again.";

export class FeedbackOffError extends Schema.TaggedError<FeedbackOffError>()(
  "FeedbackOffError",
  {},
) {
  override get message() {
    return FEEDBACK_OFF_MESSAGE;
  }
}

export type FeedbackSource = "mcp" | "cli";

// Requested reports count when their card is shown, unprompted ones when stored.
export const MAX_REPORTS_PER_TURN = 3;
// Reports from no turn, such as `fihriya feedback`, have no turn to count in.
export const MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR = 10;

// One machine sends a problem (a subject and the failed call it follows) once in this long, so a
// day's reports of a problem count machines. Repeats are kept here and not sent.
export const REPEAT_REPORT_WINDOW_HOURS = 24;

export class FeedbackLimitError extends Schema.TaggedError<FeedbackLimitError>()(
  "FeedbackLimitError",
  { scope: Schema.Literals(["turn", "hour", "cards"]) },
) {
  override get message() {
    switch (this.scope) {
      case "turn":
        return `This turn already sent ${MAX_REPORTS_PER_TURN} agent feedback reports; nothing was sent.`;
      case "cards":
        return `This turn already showed the user ${MAX_REPORTS_PER_TURN} agent feedback reports to approve; nothing was shown.`;
      case "hour":
        return `This machine already sent ${MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR} agent feedback reports outside a turn in the last hour; nothing was sent.`;
    }
  }
}

export class FeedbackNotRequestedError extends Schema.TaggedError<FeedbackNotRequestedError>()(
  "FeedbackNotRequestedError",
  { source: Schema.Literals(["mcp", "cli"]) },
) {
  override get message() {
    return this.source === "cli"
      ? "Agent feedback is set to When I ask: ask your agent in a thread to send it, so you can approve what is sent."
      : "Agent feedback is set to When I ask: send a report only when the user asks for one.";
  }
}

export class FeedbackStorageError extends Schema.TaggedError<FeedbackStorageError>()(
  "FeedbackStorageError",
  { cause: Schema.Defect() },
) {
  override get message() {
    return "Could not save agent feedback.";
  }
}

/** The MCP client label `fihriya feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "fihriya feedback cli";

/** Listed `fihriya` command paths a report may name. */
const FIHRIYA_CLI_COMMANDS: ReadonlyArray<string> = [
  "fihriya",
  "fihriya help",
  "fihriya serve",
  "fihriya app",
  "fihriya pair",
  "fihriya auth",
  "fihriya auth connect-device",
  "fihriya auth connect-device approve",
  "fihriya auth connect-device list",
  "fihriya auth connect-device revoke",
  "fihriya auth pairing",
  "fihriya auth pairing create",
  "fihriya auth pairing list",
  "fihriya auth pairing revoke",
  "fihriya auth session",
  "fihriya auth session issue",
  "fihriya auth session list",
  "fihriya auth session revoke",
  "fihriya environment",
  "fihriya environment name",
  "fihriya environment link",
  "fihriya environment list",
  "fihriya environment unlink",
  "fihriya mcp",
  "fihriya mcp url",
  "fihriya browser",
  "fihriya browser open",
  "fihriya browser setup",
  "fihriya project",
  "fihriya project add",
  "fihriya project remove",
  "fihriya project rename",
  "fihriya thread",
  "fihriya thread list",
  "fihriya thread start",
  "fihriya thread send",
  "fihriya thread show",
  "fihriya thread configure",
  "fihriya thread settle",
  "fihriya thread unsettle",
  "fihriya usage",
  "fihriya usage limits",
  "fihriya usage tokens",
  "fihriya usage cost",
  "fihriya feedback",
  "fihriya feedback list",
  "fihriya workflow",
  "fihriya workflow start",
  "fihriya workflow list",
  "fihriya workflow show",
  "fihriya workflow resume",
  "fihriya workflow cancel",
  "fihriya workflow signal",
  "fihriya workflow withdraw",
  "fihriya workflow questions",
  "fihriya workflow hooks",
  "fihriya workflow store",
  "fihriya workflow store list",
  "fihriya workflow store set",
  "fihriya workflow store delete",
  "fihriya up",
  "fihriya status",
  "fihriya service",
  "fihriya service install",
  "fihriya service restart",
  "fihriya service uninstall",
  "fihriya service status",
  "fihriya service protect",
  "fihriya update",
  "fihriya install",
  "fihriya uninstall",
  "fihriya theme",
  "fihriya theme set",
  "fihriya theme clear",
  "fihriya theme show",
  "fihriya trace",
  "fihriya trace summary",
  "fihriya doctor",
  "fihriya policy",
  "fihriya policy show",
  "fihriya policy check",
  "fihriya policy templates",
  "fihriya policy settings",
  "fihriya policy sign",
  "fihriya triage",
  "fihriya connect",
  "fihriya connect link",
  "fihriya connect login",
  "fihriya connect logout",
  "fihriya connect publish",
  "fihriya connect request",
  "fihriya connect request status",
  "fihriya connect request cancel",
  "fihriya connect status",
  "fihriya connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `fihriya-app-direct` for Fihriya tools it keeps out of Code Mode.
const FIHRIYA_PREFIX =
  /^(?:mcp[-_]{1,2})?(?:fihriya[-_]?app|t3[-_]?code)(?:[-_]direct)?(?:_{1,2}|[.:/])/iu;

/** The bare name of a registered Fihriya tool however a provider prefixed it, else undefined. */
export const resolveFihriyaToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolveFihriyaMcpToolId(name) ?? name.replace(FIHRIYA_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `fihriya-app-<thread>_`, underscores and all: the longest name wins.
  if (!/^fihriya-app-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/**
 * The stored subject: a Fihriya tool, a `fihriya` command, or `general` for anything else. An agent names
 * what it had trouble with, such as a bundled CLI; refusing that loses the report, and storing it
 * would send its free text.
 */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (FIHRIYA_CLI_COMMANDS.includes(subject)) return subject;
  return resolveFihriyaToolName(subject, toolNames) ?? "general";
};
