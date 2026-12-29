import { useGT } from "gt-react";
import { useState } from "react";

import { formatMetric, type MetricSeries } from "./experiments.logic";

const WIDTH = 320;
const HEIGHT = 72;
const PAD = 8;

/** One metric over the runs, oldest first. The table below it has the same numbers. */
export function MetricChart({ series }: { readonly series: MetricSeries }) {
  const gt = useGT();
  const [shown, setShown] = useState<number | null>(null);
  const { name, unit, better, points } = series;
  const values = points.map(({ value }) => value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const x = (index: number) => PAD + (index * (WIDTH - 2 * PAD)) / Math.max(1, points.length - 1);
  // Equal values sit in the middle.
  const y = (value: number) =>
    high === low ? HEIGHT / 2 : HEIGHT - PAD - ((value - low) / (high - low)) * (HEIGHT - 2 * PAD);
  const at = shown ?? points.length - 1;
  const point = points[at]!;
  const aim =
    better === "higher" ? gt`higher is better` : better === "lower" ? gt`lower is better` : null;
  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-xl border border-border/60 p-4">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-sm text-foreground">
          {name}
          {aim ? <span className="text-xs text-muted-foreground"> · {aim}</span> : null}
        </span>
        <span className="shrink-0 text-sm text-foreground tabular-nums">
          <span className="text-xs text-muted-foreground">{point.run} </span>
          {formatMetric(point.value)}
          {unit ? ` ${unit}` : ""}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full overflow-visible"
        role="img"
        aria-label={points.map(({ run, value }) => `${run}: ${formatMetric(value)}`).join(", ")}
        onPointerLeave={() => setShown(null)}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const left = ((event.clientX - box.left) / box.width) * WIDTH - PAD;
          const step = (WIDTH - 2 * PAD) / Math.max(1, points.length - 1);
          setShown(Math.min(points.length - 1, Math.max(0, Math.round(left / step))));
        }}
      >
        <rect width={WIDTH} height={HEIGHT} fill="transparent" />
        {shown === null ? null : (
          <line
            x1={x(at)}
            x2={x(at)}
            y1={0}
            y2={HEIGHT}
            className="stroke-border"
            strokeWidth={1}
          />
        )}
        <polyline
          points={points.map(({ value }, index) => `${x(index)},${y(value)}`).join(" ")}
          fill="none"
          className="stroke-primary"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {points.map(({ run, value }, index) => (
          <circle
            key={run}
            cx={x(index)}
            cy={y(value)}
            r={index === at ? 5 : 4}
            className="fill-primary stroke-background"
            strokeWidth={2}
          />
        ))}
      </svg>
      <p className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{gt`Lowest ${{ value: formatMetric(low) }}`}</span>
        <span>{gt`Highest ${{ value: formatMetric(high) }}`}</span>
      </p>
    </figure>
  );
}
