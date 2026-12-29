import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { ThreadId } from "@fihriya/contracts/baseSchemas";
import type { ResearchPaperListing, ResearchRole, ResearchTeam } from "@fihriya/contracts/research";
import type { WorkflowQuestion, WorkflowRun } from "@fihriya/contracts/workflow";
import { squashAtomCommandFailure } from "@fihriya/client-runtime/state/runtime";
import { readWorkflowQuestion } from "@fihriya/client-runtime/workflows";
import { T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, SquareIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentThread } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import { FihriyaWordmark } from "../FihriyaWordmark";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Radio, RadioGroup } from "../ui/radio-group";
import { ScrollArea } from "../ui/scroll-area";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { PaperHistory } from "./PaperHistory";
import {
  agentActivity,
  RESEARCH_ROLES,
  type Round,
  type RoleWork,
  teamWork,
} from "./research.logic";
import { ROLE_COPY } from "./roles";
import { TeamPicker } from "./TeamPicker";
import { usePaperRounds, usePaperRun, usePapers } from "./usePaper";

type TeamTab = "overview" | ResearchRole;
const TeamTabSchema = Schema.Literals(["overview", ...RESEARCH_ROLES]);
const isTeamTab = Schema.is(TeamTabSchema);

/** The paper's team beside its chat: an overview, and a tab with the live work of each agent. */
export function TeamPanel({
  environmentId,
  projectId,
  renderThread,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  /** An agent's own thread, live, with its composer. */
  readonly renderThread: (threadId: ThreadId, onClose: () => void) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const papers = usePapers(environmentId);
  const listing = papers.data?.papers.find((candidate) => candidate.projectId === projectId);
  const { run, question, status } = usePaperRun(environmentId, projectId);
  const rounds = usePaperRounds(environmentId, projectId);
  const answer = useAtomCommand(serverEnvironment.answerWorkflowQuestion, { reportFailure: false });
  // Kept, since the panel is gone while another of its tabs is shown.
  const [tab, setTab] = useLocalStorage<TeamTab, TeamTab>(
    `fihriya:team-tab:${projectId}`,
    "overview",
    TeamTabSchema,
  );
  if (listing === undefined) return null;
  const work = teamWork(rounds);
  const active = status !== "idle";
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 justify-center overflow-x-auto border-b border-border/60 p-2">
        <ToggleGroup
          value={[tab]}
          onValueChange={([next]) => {
            if (isTeamTab(next)) setTab(next);
          }}
          aria-label={gt`Team`}
        >
          <Toggle value="overview">
            {gt`Overview`}
            {status === "decision" ? (
              <Dot className="bg-warning" label={gt`Needs your decision`} />
            ) : null}
          </Toggle>
          {RESEARCH_ROLES.map((role) => (
            <Toggle key={role} value={role}>
              {m(ROLE_COPY[role].name)}
              {work[role].status === "working" ? (
                <Dot
                  className="bg-primary"
                  label={gt({ context: "status, an agent is at work" })`Working`}
                />
              ) : work[role].status === "failed" ? (
                <Dot className="bg-error" label={gt({ context: "status" })`Failed`} />
              ) : null}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      {tab !== "overview" ? (
        work[tab].threadId === null ? (
          <NoWorkYet role={tab} />
        ) : (
          renderThread(ThreadId.make(work[tab].threadId), () => setTab("overview"))
        )
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-8 p-6">
            {question !== undefined && run !== undefined ? (
              <Decision
                key={question.name}
                environmentId={environmentId}
                question={question}
                round={rounds[0]}
                cwd={listing.workspaceRoot}
                onAnswer={async (choice, reason) => {
                  const result = await answer({
                    environmentId,
                    input: {
                      runId: run.runId,
                      name: question.name,
                      choice,
                      ...(reason ? { reason } : {}),
                    },
                  });
                  if (result._tag === "Success") return true;
                  toastManager.add({
                    type: "error",
                    title: gt`Your decision was not saved`,
                    description: failureText(result),
                  });
                  return false;
                }}
              />
            ) : run !== undefined && active ? (
              <Progress environmentId={environmentId} run={run} paused={status === "paused"} />
            ) : (
              <p className="text-sm text-muted-foreground">
                <T>The team waits for you. Tell the chat what to do next.</T>
              </p>
            )}
            <Team
              environmentId={environmentId}
              listing={listing}
              work={work}
              active={active}
              onOpen={setTab}
              onTeamChanged={papers.refresh}
            />
            <Rounds environmentId={environmentId} cwd={listing.workspaceRoot} rounds={rounds} />
            <PaperHistory environmentId={environmentId} projectId={projectId} />
          </div>
        </ScrollArea>
      )}
    </div>
  );
}

function Dot({ className, label }: { readonly className: string; readonly label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("size-1.5 shrink-0 rounded-full", className)}
    />
  );
}

function NoWorkYet({ role }: { readonly role: ResearchRole }) {
  const m = useMessages();
  const { icon: Icon, name, job } = ROLE_COPY[role];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 p-6 text-center">
      <Icon className="mb-2 size-5 text-muted-foreground" />
      <p className="text-sm font-medium text-foreground">{m(name)}</p>
      <p className="text-sm text-muted-foreground">{m(job)}</p>
      <p className="text-xs text-muted-foreground">
        <T>Has not started yet</T>
      </p>
    </div>
  );
}

type FailedCommand = { readonly _tag: "Failure" } & Parameters<typeof squashAtomCommandFailure>[0];

const failureText = (result: FailedCommand) => {
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : undefined;
};

/** A run that needs no decision: it works, or it paused on a failed step. */
function Progress({
  environmentId,
  run,
  paused,
}: {
  readonly environmentId: EnvironmentId;
  readonly run: WorkflowRun;
  readonly paused: boolean;
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const cancel = useAtomCommand(serverEnvironment.cancelWorkflowRun, { reportFailure: false });
  const resume = useAtomCommand(serverEnvironment.resumeWorkflowRun, { reportFailure: false });
  const act = async (
    action: () => Promise<{ readonly _tag: "Success" } | FailedCommand>,
    failed: string,
  ) => {
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: failed, description: failureText(result) });
    }
  };
  const target = { environmentId, input: { runId: run.runId } };
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="min-w-0 text-sm text-muted-foreground" role="status">
        {paused
          ? (run.detail ?? gt`The team paused.`)
          : gt`The team is working. When it needs your decision, you will see it here.`}
      </p>
      <div className="flex shrink-0 gap-2">
        {paused ? (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void act(() => resume(target), gt`Could not continue`)}
          >
            <T>Continue</T>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void act(() => cancel(target), gt`Could not stop the team`)}
        >
          <SquareIcon />
          <T>Stop</T>
        </Button>
      </div>
    </div>
  );
}

/** What the review loop sends along with its question. */
const reviewOf = (request: WorkflowQuestion["request"]) => {
  const { data } = request as {
    readonly data?: { readonly summary?: unknown; readonly findings?: unknown };
  };
  return {
    summary: typeof data?.summary === "string" ? data.summary : null,
    findings: typeof data?.findings === "number" ? data.findings : null,
  };
};

/** A round's whole review as the paper's record keeps it, read when it is opened. */
function Review({
  environmentId,
  cwd,
  round,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly round: string;
}) {
  const [open, setOpen] = useState(false);
  const file = useEnvironmentQuery(
    open
      ? projectEnvironment.readFile({
          environmentId,
          input: { cwd, relativePath: `record/${round}.md` },
        })
      : null,
  );
  return (
    <details className="group text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        <T>Read the review</T>
      </summary>
      {file.data === null ? (
        <p className="mt-2 text-muted-foreground">{file.error}</p>
      ) : (
        <div className="mt-3">
          <ChatMarkdown math text={file.data.contents} cwd={cwd} environmentId={environmentId} />
        </div>
      )}
    </details>
  );
}

export function Decision({
  environmentId,
  question,
  round,
  cwd,
  onAnswer,
}: {
  readonly environmentId: EnvironmentId;
  readonly question: WorkflowQuestion;
  readonly round: Round | undefined;
  readonly cwd: string;
  /** Whether the answer was saved. */
  readonly onAnswer: (choice: string, reason: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const titleId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const { title, choices } = readWorkflowQuestion(question);
  const { summary, findings } = reviewOf(question.request);
  const suggested = round?.verdict === "pass" ? "Accept" : "Revise";
  const send = async () => {
    if (picked === null) return;
    setSending(true);
    // Once it is saved, the question goes away and this card with it.
    if (!(await onAnswer(picked, reason.trim()))) setSending(false);
  };
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col overflow-clip rounded-2xl border border-border bg-card"
    >
      <div className="flex flex-col gap-3 p-5">
        <p className="flex items-center gap-2.5 text-xs text-muted-foreground tabular-nums">
          <FihriyaWordmark aria-hidden className="h-3 w-auto text-foreground" />
          {round?.name}
          {findings ? (
            <>
              <span aria-hidden>·</span>
              {findings === 1 ? gt`1 finding` : gt`${{ count: findings }} findings`}
            </>
          ) : null}
        </p>
        <h2 id={titleId} className="text-lg font-semibold tracking-tight text-foreground">
          {round?.verdict === "revise"
            ? gt`The reviewer asks for changes.`
            : round?.verdict === "pass"
              ? gt`The reviewer accepts the paper.`
              : title}{" "}
          {round?.verdict ? (
            <span className="text-muted-foreground">
              <T>What next?</T>
            </span>
          ) : null}
        </h2>
        {summary === null ? null : (
          <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground" dir="auto">
            {summary}
          </p>
        )}
        {round === undefined ? null : (
          <Review environmentId={environmentId} cwd={cwd} round={round.name} />
        )}
      </div>
      {/* Stays in sight below a long review that is open. */}
      <div className="sticky bottom-0 border-t border-border bg-card">
        <RadioGroup
          aria-labelledby={titleId}
          value={picked}
          disabled={sending}
          onValueChange={(value) => setPicked(value as string)}
        >
          <div className="divide-y divide-border/60">
            {choices.map((choice) => (
              <label
                key={choice.value}
                className="flex cursor-pointer items-center gap-3 px-5 py-3 transition-colors hover:bg-accent/50 has-data-checked:bg-accent"
              >
                <Radio
                  value={choice.value}
                  aria-labelledby={`${titleId}-${choice.value}`}
                  aria-describedby={`${titleId}-${choice.value}-does`}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    id={`${titleId}-${choice.value}`}
                    className="text-sm font-medium text-foreground"
                  >
                    {choice.value}
                  </span>
                  <span
                    id={`${titleId}-${choice.value}-does`}
                    className="text-xs text-muted-foreground"
                  >
                    {choice.description}
                  </span>
                </span>
                {choice.value === suggested ? (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    <T>Suggested</T>
                  </span>
                ) : null}
              </label>
            ))}
          </div>
        </RadioGroup>
        <form
          className="flex items-center gap-2 border-t border-border/60 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Input
            value={reason}
            disabled={sending}
            aria-label={gt`Your remarks for the team`}
            placeholder={gt`Your remarks for the team (optional)`}
            onChange={(event) => setReason(event.currentTarget.value)}
          />
          <Button type="submit" disabled={sending || picked === null}>
            <T>Confirm</T>
          </Button>
        </form>
      </div>
    </section>
  );
}

function Team({
  environmentId,
  listing,
  work,
  active,
  onOpen,
  onTeamChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly listing: ResearchPaperListing;
  readonly work: Readonly<Record<ResearchRole, RoleWork>>;
  readonly active: boolean;
  readonly onOpen: (role: ResearchRole) => void;
  readonly onTeamChanged: () => void;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState(false);
  // What was picked last, so two quick changes do not undo each other while they are saved.
  const [picked, setPicked] = useState<ResearchTeam | null>(null);
  const team = picked ?? listing.paper.team;
  const setTeam = useAtomCommand(serverEnvironment.setResearchTeam, { reportFailure: false });
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm text-muted-foreground">
          <T>Team</T>
        </h2>
        <Button size="xs" variant="ghost-muted" onClick={() => setEditing(!editing)}>
          {editing ? gt({ context: "verb, ends editing" })`Done` : gt`Change models`}
        </Button>
      </div>
      {editing ? (
        <>
          <TeamPicker
            environmentId={environmentId}
            team={team}
            onChange={(next) => {
              setPicked(next);
              void setTeam({
                environmentId,
                input: { projectId: listing.projectId, team: next },
              }).then((result) => {
                if (result._tag === "Success") return onTeamChanged();
                setPicked(null);
                toastManager.add({
                  type: "error",
                  title: gt`The team was not changed`,
                  description: failureText(result),
                });
              });
            }}
          />
          {active ? (
            <p className="text-xs text-muted-foreground">
              <T>New models join when you start the team again.</T>
            </p>
          ) : null}
        </>
      ) : (
        <ul className="grid gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60">
          {RESEARCH_ROLES.map((role) => (
            <Member
              key={role}
              environmentId={environmentId}
              role={role}
              model={team[role].model}
              work={work[role]}
              onOpen={() => onOpen(role)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Member({
  environmentId,
  role,
  model,
  work,
  onOpen,
}: {
  readonly environmentId: EnvironmentId;
  readonly role: ResearchRole;
  readonly model: string;
  readonly work: RoleWork;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { icon: Icon, name, job } = ROLE_COPY[role];
  const { threadId, status } = work;
  const thread = useEnvironmentThread(
    environmentId,
    threadId === null ? null : ThreadId.make(threadId),
  );
  // Before its first step, what it is there for.
  const activity = agentActivity(Option.getOrNull(thread.data)) ?? m(job);
  const word =
    status === "working"
      ? gt({ context: "status, an agent is at work" })`Working`
      : status === "failed"
        ? gt({ context: "status" })`Failed`
        : status === "done"
          ? gt({ context: "status" })`Done`
          : status === "stopped"
            ? gt({ context: "status" })`Stopped`
            : gt`Has not started yet`;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full cursor-pointer gap-3 bg-background px-4 py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Icon
          className={cn(
            "mt-0.5 size-4 shrink-0",
            status === "working" ? "text-primary" : "text-muted-foreground",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className="text-sm font-medium text-foreground">{m(name)}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{model}</span>
            <span
              className={cn(
                "flex shrink-0 items-center gap-1.5 text-xs",
                status === "working"
                  ? "text-primary"
                  : status === "failed"
                    ? "text-destructive-foreground"
                    : "text-muted-foreground",
              )}
            >
              {status === "working" ? (
                <span aria-hidden className="size-1.5 rounded-full bg-primary" />
              ) : null}
              {word}
            </span>
          </span>
          <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground" dir="auto">
            {activity}
          </span>
        </span>
      </button>
    </li>
  );
}

/** The loop, newest round first: what was written, what the reviewer found, what was decided. */
function Rounds({
  environmentId,
  cwd,
  rounds,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly rounds: ReadonlyArray<Round>;
}) {
  const gt = useGT();
  if (rounds.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm text-muted-foreground">
        <T>Rounds</T>
      </h2>
      <ol className="flex flex-col">
        {rounds.map((round) => (
          <li
            key={round.name}
            className="relative flex flex-col gap-1.5 border-l border-border pb-6 pl-5 last:pb-0"
          >
            <span
              aria-hidden
              className={cn(
                "absolute top-1.5 -left-[4.5px] size-2 rounded-full",
                round.decision === null && !round.stopped && !round.unreviewed
                  ? "bg-primary"
                  : "bg-muted-foreground",
              )}
            />
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">{round.name}</span>
              <span className="text-xs text-muted-foreground">
                {round.decision?.choice ??
                  (round.stopped
                    ? gt({ context: "status" })`Stopped`
                    : round.unreviewed
                      ? gt({ context: "status" })`Done`
                      : round.verdict === null
                        ? round.roles.author.status === "working" ||
                          round.roles.librarian.status === "working"
                          ? gt({ context: "status, an agent is at work" })`Working`
                          : gt`In review`
                        : round.verdict === "pass"
                          ? gt`Reviewer accepts`
                          : gt`Reviewer asks for changes`)}
              </span>
            </p>
            {round.written ? (
              <p className="line-clamp-3 text-sm text-muted-foreground" dir="auto">
                {round.written}
              </p>
            ) : null}
            {round.verdict === null ? null : (
              <Review environmentId={environmentId} cwd={cwd} round={round.name} />
            )}
            {round.decision?.reason ? (
              <p className="text-sm text-foreground" dir="auto">
                “{round.decision.reason}”
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
