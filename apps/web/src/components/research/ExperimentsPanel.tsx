import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Experiment, ExperimentRun } from "@t3tools/contracts/experiment";
import { Link } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ChartScatterIcon,
  FileIcon,
  FlaskConicalIcon,
  GaugeIcon,
  type LucideIcon,
  MessageSquareIcon,
  PlayIcon,
  SigmaIcon,
  SquareIcon,
  WavesIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useAssetUrlState } from "../../assets/assetUrls";
import { cn } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { toastManager } from "../ui/toast";
import { ExperimentApproval } from "./ExperimentApproval";
import {
  experimentState,
  type ExperimentState,
  formatMetric,
  isPicture,
  metricSeries,
  runTime,
} from "./experiments.logic";
import { MetricChart } from "./MetricChart";
import { usePapers } from "./usePaper";
import { failureText, useExperiments, useRepeated } from "./useExperiments";

const REFRESH_MS = 4_000;
const LOG_REFRESH_MS = 2_000;

const KINDS: Record<
  Experiment["plan"]["kind"],
  { readonly icon: LucideIcon; readonly name: string }
> = {
  "model-evaluation": { icon: GaugeIcon, name: msg("Model evaluation") },
  mathematics: { icon: SigmaIcon, name: msg("Mathematics") },
  simulation: { icon: WavesIcon, name: msg("Simulation") },
  "data-analysis": { icon: ChartScatterIcon, name: msg("Data analysis") },
  other: { icon: FlaskConicalIcon, name: msg("Experiment") },
};

const STARTERS = [
  {
    kind: "model-evaluation",
    prompt: msg(
      "Plan an experiment that evaluates one of my connected models on a task that matters for this paper.",
    ),
  },
  {
    kind: "mathematics",
    prompt: msg("Plan an experiment that checks a mathematical claim of this paper by computer."),
  },
  {
    kind: "simulation",
    prompt: msg("Plan a simulation that answers a question of this paper."),
  },
  {
    kind: "data-analysis",
    prompt: msg("Plan an analysis of the data of this paper, with the right statistical test."),
  },
] as const;

/** The paper's experiments beside its chat: what waits for approval, what runs, and every result. */
export function ExperimentsPanel({
  environmentId,
  projectId,
  onOpenFile,
  onAsk,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly onOpenFile: (relativePath: string) => void;
  /** Puts a text into the chat's message box. */
  readonly onAsk: (text: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const query = useExperiments(environmentId, projectId, REFRESH_MS);
  const cwd = usePapers(environmentId).data?.papers.find(
    (paper) => paper.projectId === projectId,
  )?.workspaceRoot;
  const [open, setOpen] = useState<string | null>(null);
  const experiments = query.data?.experiments ?? [];
  const chosen = experiments.find(({ id }) => id === open);
  if (query.data === null) {
    return (
      <p className="p-6 text-sm text-muted-foreground" role="status">
        {query.error ?? <T>Reading the experiments…</T>}
      </p>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        {chosen === undefined ? (
          <h2 className="px-1 text-sm text-foreground">
            <T>Experiments</T>
          </h2>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>
            <ArrowLeftIcon />
            <T>All experiments</T>
          </Button>
        )}
        <Button size="sm" variant="ghost-muted" render={<Link to="/settings/models" />}>
          <T>Models & compute</T>
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {chosen !== undefined && cwd !== undefined ? (
          <Detail
            key={chosen.id}
            environmentId={environmentId}
            projectId={projectId}
            cwd={cwd}
            experiment={chosen}
            onChanged={query.refresh}
            onOpenFile={onOpenFile}
            onAsk={onAsk}
          />
        ) : (
          <div className="flex flex-col gap-8 p-6">
            {experiments.length === 0 ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                <T>
                  Ask the chat for an experiment. An agent plans it and writes the code, you approve
                  where and how long it runs, and every run stays here with its numbers.
                </T>
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60">
                {experiments.map((experiment) => (
                  <Row
                    key={experiment.id}
                    experiment={experiment}
                    onOpen={() => setOpen(experiment.id)}
                  />
                ))}
              </ul>
            )}
            <section className="flex flex-col gap-2">
              <h3 className="text-sm text-muted-foreground">
                {experiments.length === 0 ? gt`Start with` : gt`Plan another`}
              </h3>
              <div className="flex flex-wrap gap-2">
                {STARTERS.map(({ kind, prompt }) => {
                  const { icon: Icon, name } = KINDS[kind];
                  return (
                    <Button key={kind} size="sm" variant="outline" onClick={() => onAsk(m(prompt))}>
                      <Icon />
                      {m(name)}
                    </Button>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

function State({ state }: { readonly state: ExperimentState }) {
  const gt = useGT();
  const words: Record<ExperimentState, string> = {
    running: gt({ context: "status of an experiment" })`Running`,
    approval: gt`Needs your approval`,
    declined: gt({ context: "status of an experiment" })`Declined`,
    ready: gt({ context: "status of an experiment" })`Approved`,
    done: gt({ context: "status" })`Done`,
    failed: gt({ context: "status" })`Failed`,
  };
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1.5 text-xs",
        state === "running"
          ? "text-primary"
          : state === "failed"
            ? "text-destructive-foreground"
            : state === "approval"
              ? "text-foreground"
              : "text-muted-foreground",
      )}
    >
      {state === "running" || state === "approval" ? (
        <span
          aria-hidden
          className={cn("size-1.5 rounded-full", state === "running" ? "bg-primary" : "bg-warning")}
        />
      ) : null}
      {words[state]}
    </span>
  );
}

function Row({
  experiment,
  onOpen,
}: {
  readonly experiment: Experiment;
  readonly onOpen: () => void;
}) {
  const { icon: Icon } = KINDS[experiment.plan.kind];
  const series = metricSeries(experiment)[0];
  const last = series?.points.at(-1);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full cursor-pointer gap-3 bg-background px-4 py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
              {experiment.plan.title}
            </span>
            <State state={experimentState(experiment)} />
          </span>
          <span className="flex gap-2 text-xs text-muted-foreground tabular-nums">
            {experiment.id}
            {series !== undefined && last !== undefined ? (
              <span className="min-w-0 truncate">
                {series.name} {formatMetric(last.value)} {series.unit}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function Detail({
  environmentId,
  projectId,
  cwd,
  experiment,
  onChanged,
  onOpenFile,
  onAsk,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly experiment: Experiment;
  readonly onChanged: () => void;
  readonly onOpenFile: (relativePath: string) => void;
  readonly onAsk: (text: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { id, plan, runs, approval, declined } = experiment;
  const [picked, setPicked] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = useAtomCommand(serverEnvironment.runExperiment, { reportFailure: false });
  const stop = useAtomCommand(serverEnvironment.stopExperiment, { reportFailure: false });
  const state = experimentState(experiment);
  const shown = runs.find((each) => each.id === picked) ?? runs[0];
  const series = metricSeries(experiment);
  const charts = series.filter(({ points }) => points.length > 1);
  const single = series.filter(({ points }) => points.length === 1);
  const left = approval === null ? 0 : approval.runs - approval.used;
  const act = async (command: typeof run, failed: string) => {
    setBusy(true);
    const result = await command({ environmentId, input: { projectId, id } });
    setBusy(false);
    setPicked(null);
    onChanged();
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: failed, description: failureText(result) });
    }
  };
  return (
    <div className="flex flex-col gap-8 p-6">
      <header className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
          {id}
          <span aria-hidden>·</span>
          {m(KINDS[plan.kind].name)}
          <span aria-hidden>·</span>
          <State state={state} />
        </p>
        <h2 className="text-lg font-semibold tracking-tight text-foreground" dir="auto">
          {plan.title}
        </h2>
        <div className="flex flex-wrap gap-2">
          {state === "running" ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void act(stop, gt`Could not stop the run`)}
            >
              <SquareIcon />
              <T>Stop</T>
            </Button>
          ) : left > 0 ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void act(run, gt`The run did not start`)}
            >
              <PlayIcon />
              {runs.length === 0 ? gt`Run` : gt`Run again`}
              <span className="tabular-nums opacity-70">{gt`${{ count: left }} left`}</span>
            </Button>
          ) : null}
          {approval !== null && state !== "running" && !asking ? (
            <Button size="sm" variant="ghost-muted" onClick={() => setAsking(true)}>
              {left > 0 ? gt`Change limits` : gt`Approve more runs`}
            </Button>
          ) : null}
          {runs.length > 0 && state !== "running" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                onAsk(
                  gt`Read every run of experiment ${{ id }} and tell me what it shows, what it does not show, and what to do next.`,
                )
              }
            >
              <MessageSquareIcon />
              <T>Discuss in chat</T>
            </Button>
          ) : null}
        </div>
      </header>

      {state !== "running" && (asking || approval === null) ? (
        <ExperimentApproval
          environmentId={environmentId}
          projectId={projectId}
          experiment={experiment}
          onDone={() => {
            setAsking(false);
            onChanged();
          }}
        />
      ) : null}
      {declined ? (
        <p className="text-sm text-muted-foreground" dir="auto">
          {gt`You declined this plan: ${{ declined }}`}
        </p>
      ) : null}

      {single.length > 0 ? (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60">
          {single.map(({ name, unit, points }) => (
            <div key={name} className="flex min-w-0 flex-col gap-1 bg-background px-4 py-3">
              <dt className="truncate text-xs text-muted-foreground">{name}</dt>
              <dd className="text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {formatMetric(points[0]!.value)}
                {unit ? <span className="text-sm text-muted-foreground"> {unit}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {charts.length > 0 ? (
        <section className="@container">
          <div className="grid gap-3 @xl:grid-cols-2">
            {charts.map((series) => (
              <MetricChart key={series.name} series={series} />
            ))}
          </div>
        </section>
      ) : null}

      {shown === undefined ? null : (
        <>
          <Runs experiment={experiment} shown={shown.id} onPick={setPicked} />
          <RunDetail
            key={shown.id}
            environmentId={environmentId}
            projectId={projectId}
            cwd={cwd}
            id={id}
            run={shown}
            onOpenFile={onOpenFile}
          />
        </>
      )}

      <section className="flex flex-col gap-4">
        <h3 className="text-sm text-muted-foreground">
          <T>Plan</T>
        </h3>
        <Fact name={gt`Question`}>{plan.question}</Fact>
        <Fact name={gt`Method`}>{plan.method}</Fact>
        <Fact name={gt`What would answer it`}>{plan.success}</Fact>
        <Fact name={gt`Command`}>
          <code className="font-mono text-xs break-words whitespace-pre-wrap">{plan.command}</code>
        </Fact>
        {plan.models.length > 0 ? <Fact name={gt`Models`}>{plan.models.join(", ")}</Fact> : null}
      </section>
    </div>
  );
}

function Fact({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">{name}</p>
      <div className="text-sm leading-relaxed text-foreground" dir="auto">
        {children}
      </div>
    </div>
  );
}

function useStatusWord() {
  const gt = useGT();
  return (status: ExperimentRun["status"]) =>
    ({
      running: gt({ context: "status of an experiment" })`Running`,
      completed: gt({ context: "status" })`Done`,
      failed: gt({ context: "status" })`Failed`,
      stopped: gt({ context: "status" })`Stopped`,
      interrupted: gt({ context: "status of an experiment" })`Interrupted`,
    })[status];
}

/** Every run, also the ones that failed: leaving one out would change what the result means. */
function Runs({
  experiment,
  shown,
  onPick,
}: {
  readonly experiment: Experiment;
  readonly shown: string;
  readonly onPick: (run: string) => void;
}) {
  const gt = useGT();
  const word = useStatusWord();
  const metrics = metricSeries(experiment).slice(0, 4);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm text-muted-foreground">
        <T>Runs</T>
      </h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{gt({ context: "noun, one run of an experiment" })`Run`}</TableHead>
            <TableHead>{gt`Result`}</TableHead>
            {metrics.map(({ name, unit }) => (
              <TableHead key={name} className="text-right">
                {name}
                {unit ? ` (${unit})` : ""}
              </TableHead>
            ))}
            <TableHead className="text-right">{gt`Time`}</TableHead>
            <TableHead className="w-full">{gt`What was tried`}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {experiment.runs.map((run) => (
            <TableRow key={run.id} data-state={run.id === shown ? "selected" : undefined}>
              <TableCell>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-pressed={run.id === shown}
                  onClick={() => onPick(run.id)}
                >
                  {run.id}
                </Button>
              </TableCell>
              <TableCell>{word(run.status)}</TableCell>
              {metrics.map(({ name }) => (
                <TableCell key={name} className="text-right">
                  {run.metrics[name] === undefined ? "–" : formatMetric(run.metrics[name])}
                </TableCell>
              ))}
              <TableCell className="text-right whitespace-nowrap">{runTime(run) ?? "–"}</TableCell>
              <TableCell className="min-w-40 whitespace-normal" dir="auto">
                {run.note}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

function RunDetail({
  environmentId,
  projectId,
  cwd,
  id,
  run,
  onOpenFile,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly id: Experiment["id"];
  readonly run: ExperimentRun;
  readonly onOpenFile: (relativePath: string) => void;
}) {
  const gt = useGT();
  const log = useEnvironmentQuery(
    serverEnvironment.researchExperimentLog({
      environmentId,
      input: { projectId, id, run: run.id },
    }),
  );
  useRepeated(log.refresh, run.status === "running" ? LOG_REFRESH_MS : null);
  const pictures = run.files.filter(isPicture);
  const files = run.files.filter((file) => !isPicture(file));
  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-sm text-muted-foreground tabular-nums">
        {gt`Run ${{ run: run.id }}`}
        {run.detail ? ` · ${run.detail}` : ""}
      </h3>
      {pictures.map((file) => (
        <Picture key={file} environmentId={environmentId} cwd={cwd} file={file} />
      ))}
      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {files.map((file) => (
            <li key={file}>
              <Button size="xs" variant="outline" onClick={() => onOpenFile(file)}>
                <FileIcon />
                {file.split("/results/").at(-1)}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <pre
        // The newest line stays in sight while it grows.
        className="flex max-h-96 flex-col-reverse overflow-auto rounded-xl border border-border/60 bg-muted/30 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground"
        tabIndex={0}
        aria-label={gt`Output of the run`}
      >
        <code>
          {log.data?.log ||
            (run.status === "running" ? gt`Waiting for output…` : gt`The run said nothing.`)}
        </code>
      </pre>
    </section>
  );
}

function Picture({
  environmentId,
  cwd,
  file,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly file: string;
}) {
  const asset = useAssetUrlState(environmentId, {
    _tag: "draft-workspace-file",
    cwd,
    path: file,
  });
  if (asset._tag !== "Success") return null;
  return (
    <img
      src={asset.url}
      alt={file.split("/").at(-1)}
      className="w-full rounded-xl border border-border/60 bg-white object-contain"
    />
  );
}
