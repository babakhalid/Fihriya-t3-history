import {
  RESEARCH_ROLES,
  type ResearchRole,
  type ResearchTeam,
  researchRunTag,
} from "@fihriya/contracts/research";
import { sideThreadKindOf } from "@fihriya/client-runtime/side-thread";
import type { EnvironmentThreadShell } from "@fihriya/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@fihriya/contracts/orchestrationV2";
import type { ModelSelection } from "@fihriya/contracts/modelSelection";
import type { WorkflowRun, WorkflowStep } from "@fihriya/contracts/workflow";

export type RoleStatus = "idle" | "working" | "done" | "failed" | "stopped";

export interface RoleWork {
  readonly status: RoleStatus;
  readonly threadId: string | null;
}

/** One round of the review loop, read from the steps of its run. */
export interface Round {
  readonly name: string;
  readonly roles: Readonly<Record<ResearchRole, RoleWork>>;
  /** The run is over and nobody was asked to review. */
  readonly unreviewed: boolean;
  /** The researcher ended the run before this round was decided. */
  readonly stopped: boolean;
  readonly written: string | null;
  /** What the reviewer concluded; the review itself is in the paper's `record/`. */
  readonly verdict: "pass" | "revise" | null;
  readonly decision: { readonly choice: string; readonly reason: string | null } | null;
}

const IDLE: RoleWork = { status: "idle", threadId: null };
const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
const textField = (value: unknown, name: string) => {
  const found = field(value, name);
  return typeof found === "string" ? found : null;
};

/** Fihriya cuts a long result and hands over the start of its JSON as text, which has the verdict first. */
const verdictOf = (review: unknown) => {
  const found =
    typeof review === "string"
      ? /^\{"verdict":"(\w+)"/.exec(review)?.[1]
      : textField(review, "verdict");
  return found === "pass" || found === "revise" ? found : null;
};

const workOf = (step: WorkflowStep | undefined, stopped: boolean): RoleWork =>
  step === undefined
    ? IDLE
    : {
        status:
          step.status === "completed"
            ? "done"
            : stopped
              ? "stopped"
              : step.status === "failed"
                ? "failed"
                : "working",
        threadId: step.threadId,
      };

/** The rounds of a run, newest first. Stopping a run fails its open steps, which is no failure. */
export function roundsOf(
  steps: ReadonlyArray<WorkflowStep>,
  runStatus?: WorkflowRun["status"],
): ReadonlyArray<Round> {
  const stopped = runStatus === "cancelled";
  const names = new Set(
    steps.flatMap((step) => /^(?:author|librarian|reviewer)\/(R\d+)$/.exec(step.name)?.[1] ?? []),
  );
  return [...names].toReversed().map((name) => {
    const find = (kind: string) => steps.find((step) => step.name === `${kind}/${name}`);
    const review = find("reviewer")?.result ?? null;
    const decision = find("decision")?.result ?? null;
    const choice = textField(decision, "choice");
    return {
      name,
      roles: {
        author: workOf(find("author"), stopped),
        reviewer: workOf(find("reviewer"), stopped),
        librarian: workOf(find("librarian"), stopped),
      },
      stopped: stopped && choice === null,
      unreviewed: runStatus === "completed" && review === null,
      written:
        textField(find("author")?.result, "summary") ??
        textField(find("librarian")?.result, "summary"),
      verdict: verdictOf(review),
      decision: choice === null ? null : { choice, reason: textField(decision, "reason") },
    };
  });
}

/** What each agent is doing now: its work in the newest round it has taken part in. */
export function teamWork(rounds: ReadonlyArray<Round>): Readonly<Record<ResearchRole, RoleWork>> {
  const latest = (role: ResearchRole) =>
    rounds.map((round) => round.roles[role]).find((work) => work.status !== "idle") ?? IDLE;
  return {
    author: latest("author"),
    reviewer: latest("reviewer"),
    librarian: latest("librarian"),
  };
}

/** A paper's runs, newest first. */
export const paperRuns = (runs: ReadonlyArray<WorkflowRun>, projectId: ProjectId) => {
  const tag = researchRunTag(projectId);
  return runs
    .filter((run) => run.tags?.includes(tag))
    .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt));
};

export type PaperStatus = "decision" | "working" | "paused" | "idle";

export function paperStatus(run: WorkflowRun | undefined, hasQuestion: boolean): PaperStatus {
  if (run === undefined || run.endedAt !== null) return "idle";
  if (hasQuestion) return "decision";
  return run.status === "paused" ? "paused" : "working";
}

/**
 * The team a new paper starts with. The reviewer gets another provider when there is one: a model
 * is a poor judge of its own work.
 */
export function defaultTeam(models: ReadonlyArray<ModelSelection>): ResearchTeam | null {
  const [first] = models;
  if (first === undefined) return null;
  const other = models.find((model) => model.instanceId !== first.instanceId) ?? first;
  return { author: first, reviewer: other, librarian: first };
}

/** What an agent is busy with now, else the last thing it said. Null before either. */
export function agentActivity(
  thread: Pick<OrchestrationV2ThreadProjection, "messages" | "turnItems"> | null,
): string | null {
  const busy = thread?.turnItems.findLast(
    (item) => item.status === "running" && item.title?.trim(),
  )?.title;
  const said = thread?.messages.findLast(
    (message) => message.role === "assistant" && message.text.trim() !== "",
  )?.text;
  // One paragraph of plain text: the thread itself shows the formatting.
  return (
    (busy ?? said)
      ?.trim()
      .split(/\n\s*\n/)[0]!
      .replace(/[*_`#]/g, "") ?? null
  );
}

type ChatThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "projectId" | "updatedAt" | "lineage" | "workflowRun"
>;

/** The researcher's own chat, not a thread of the team, a side chat or a subagent. */
export const isOwnChat = (thread: ChatThread) =>
  thread.workflowRun == null && sideThreadKindOf(thread) === null;

/** The chat a paper opens: the one the researcher used last. */
export const latestChat = <Thread extends ChatThread>(
  threads: ReadonlyArray<Thread>,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): Thread | undefined =>
  threads
    .filter(
      (thread) =>
        thread.environmentId === environmentId &&
        thread.projectId === projectId &&
        isOwnChat(thread),
    )
    .toSorted((left, right) => (left.updatedAt < right.updatedAt ? 1 : -1))[0];

/** A file name from the manuscript's title. */
export const exportName = (contents: string, extension: string) => {
  const title = /^# (.+)$/m.exec(contents)?.[1] ?? "";
  const name = title
    .replaceAll(/[*_`]/g, "")
    .replaceAll(/[\\/:?"<>|]+/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return `${name || "paper"}.${extension}`;
};

export { RESEARCH_ROLES };
