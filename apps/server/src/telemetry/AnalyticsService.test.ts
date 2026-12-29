import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as AnalyticsService from "./AnalyticsService.ts";

// The layer needs no HTTP client, so nothing in it can reach the network.
it.effect("stays off, even when a client asks for full telemetry", () =>
  Effect.gen(function* () {
    const analytics = yield* AnalyticsService.AnalyticsService;
    expect(yield* analytics.setTier({ tier: "full" } as never)).toEqual({
      effectiveTier: "off",
      configuredTier: "off",
    });
    expect(yield* analytics.record("feature.used", { feature: "x" })).toBe(false);
    expect(yield* analytics.recordError({} as never)).toBe(false);
  }).pipe(Effect.provide(AnalyticsService.layer)),
);
