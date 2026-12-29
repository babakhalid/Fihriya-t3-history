import type { Experiment, ExperimentRun } from "@t3tools/contracts/experiment";

export type ExperimentState = "running" | "approval" | "declined" | "ready" | "done" | "failed";

/** What an experiment waits for, or how its last run ended. */
export const experimentState = ({
  approval,
  declined,
  runs,
}: Pick<Experiment, "approval" | "declined" | "runs">): ExperimentState => {
  const status = runs[0]?.status;
  if (status === "running") return "running";
  if (declined !== null) return "declined";
  if (approval === null) return "approval";
  if (status === undefined) return "ready";
  return status === "completed" ? "done" : "failed";
};

export interface MetricPoint {
  readonly run: string;
  readonly value: number;
}

/** Each metric with its value in every run that has one, oldest first. Planned ones come first. */
export const metricSeries = (experiment: Pick<Experiment, "plan" | "runs">) => {
  const planned = experiment.plan.metrics.map(({ name }) => name);
  const found = experiment.runs.flatMap((run) => Object.keys(run.metrics));
  return [...new Set([...planned, ...found])].flatMap((name) => {
    const points = experiment.runs.toReversed().flatMap((run): ReadonlyArray<MetricPoint> => {
      const value = run.metrics[name];
      return value === undefined ? [] : [{ run: run.id, value }];
    });
    const metric = experiment.plan.metrics.find((each) => each.name === name);
    return points.length === 0
      ? []
      : [{ name, unit: metric?.unit ?? "", better: metric?.better ?? "neither", points }];
  });
};
export type MetricSeries = ReturnType<typeof metricSeries>[number];

export const formatMetric = (value: number) =>
  value !== 0 && (Math.abs(value) >= 1e6 || Math.abs(value) < 1e-3)
    ? value.toExponential(2)
    : String(Number(value.toPrecision(4)));

/** How long a run took, such as `4 s` or `1 h 12 min`. Null while it runs. */
export const runTime = ({ startedAt, endedAt }: Pick<ExperimentRun, "startedAt" | "endedAt">) => {
  if (endedAt === null) return null;
  const seconds = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

export const isPicture = (file: string) => /\.(png|jpe?g|svg|webp|gif)$/i.test(file);
