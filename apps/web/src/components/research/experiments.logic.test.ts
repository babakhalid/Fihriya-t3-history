import type { Experiment } from "@t3tools/contracts/experiment";
import { expect, it } from "vite-plus/test";

import { experimentState, formatMetric, metricSeries, runTime } from "./experiments.logic";

const run = (id: string, status: string, metrics: Record<string, number> = {}) =>
  ({ id, status, metrics }) as unknown as Experiment["runs"][number];
const approval = { runs: 5, used: 1, at: "" };

it("says what an experiment waits for", () => {
  const state = (value: object) =>
    experimentState({
      approval: null,
      declined: null,
      runs: [],
      ...value,
    } as unknown as Experiment);
  expect(state({})).toBe("approval");
  expect(state({ declined: "too costly" })).toBe("declined");
  expect(state({ approval })).toBe("ready");
  expect(state({ approval, runs: [run("002", "failed"), run("001", "completed")] })).toBe("failed");
  // It still runs although its approval was changed meanwhile.
  expect(state({ runs: [run("001", "running")] })).toBe("running");
});

it("keeps every run of a metric, oldest first, and the planned metrics before the others", () => {
  const series = metricSeries({
    plan: { metrics: [{ name: "accuracy", better: "higher" }] },
    runs: [
      run("003", "completed", { seconds: 2, accuracy: 0.8 }),
      run("002", "failed"),
      run("001", "completed", { seconds: 3, accuracy: 0.9 }),
    ],
  } as unknown as Experiment);
  expect(series.map(({ name, better }) => [name, better])).toEqual([
    ["accuracy", "higher"],
    ["seconds", "neither"],
  ]);
  expect(series[0]!.points).toEqual([
    { run: "001", value: 0.9 },
    { run: "003", value: 0.8 },
  ]);
});

it("writes numbers and times shortly", () => {
  expect([0.912345, 1234, 0.00001, 0, 5e7].map(formatMetric)).toEqual([
    "0.9123",
    "1234",
    "1.00e-5",
    "0",
    "5.00e+7",
  ]);
  const took = (endedAt: string | null) => runTime({ startedAt: "2026-01-01T00:00:00Z", endedAt });
  expect([null, "2026-01-01T00:00:04Z", "2026-01-01T01:12:00Z"].map(took)).toEqual([
    null,
    "4 s",
    "1 h 12 min",
  ]);
});
