import {
  TelemetryLockedError,
  type ServerSetTelemetryTierInput,
  type ServerTelemetryStatus,
} from "@fihriya/contracts/server";
import { type ServerSettingsError } from "@fihriya/contracts/settings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { type TelemetryOwner } from "./Identify.ts";

/**
 * An automatic error report: closed codes and app frames, never a message or a stack. Callers
 * take the frames from the stack with `extractAppStackFrames`.
 */
export interface AnalyticsErrorReport {
  readonly runtime: "server" | "web" | "desktop";
  readonly source: string;
  readonly errorTag: string;
  readonly appFrames?: ReadonlyArray<string> | undefined;
  readonly provider?: string | undefined;
  readonly rawModel?: string | undefined;
}

export class AnalyticsService extends Context.Service<
  AnalyticsService,
  {
    /** This host's tier and any lock or pause. */
    readonly status: Effect.Effect<ServerTelemetryStatus>;
    /** Emits the status now and after each change, for clients that show it. */
    readonly statusChanges: Stream.Stream<ServerTelemetryStatus>;

    /**
     * Whether the event was queued to send. False when telemetry is off or the event is not
     * sent at the current tier. Only the fields `eventProjection.ts` lists for the tier are kept.
     */
    readonly record: (
      event: string,
      properties?: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<boolean>;

    /** Queues an `error.reported` at Full, once per fingerprint per hour. */
    readonly recordError: (report: AnalyticsErrorReport) => Effect.Effect<boolean>;

    /**
     * Saves a telemetry choice on this host unless a policy or the environment locks it. Lowering
     * drops what is queued above the new tier. `fleet_sync` can only lower.
     */
    readonly setTier: (
      input: ServerSetTelemetryTierInput,
    ) => Effect.Effect<ServerTelemetryStatus, TelemetryLockedError | ServerSettingsError>;

    readonly flush: Effect.Effect<void>;

    /**
     * Records `install.owner_observed` for each owner of this install that the
     * server read itself or a connecting client reported. Each owner is sent once
     * per server process, so reconnects and repeated reads are free. An opt-out forgets them, so
     * a link counts again only when its owner is observed afresh.
     */
    readonly recordOwners: (
      owners: ReadonlyArray<TelemetryOwner>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void>;

    /**
     * `recordOwners` for owners that stay observed until the scope closes, such as a connected
     * client's. They are observed again when telemetry is turned back on.
     */
    readonly watchOwners: (
      owners: ReadonlyArray<TelemetryOwner>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("fihriya/telemetry/AnalyticsService") {}

const OFF = { effectiveTier: "off", configuredTier: "off" } as const;

/** Fihriya sends no usage data: every caller gets this service, which has no network access. */
export const layer = Layer.succeed(
  AnalyticsService,
  AnalyticsService.of({
    status: Effect.succeed(OFF),
    statusChanges: Stream.succeed(OFF),
    // oxlint-disable-next-line effecttsgo/effect-fn-opportunity -- a constant does no work to trace
    record: () => Effect.succeed(false),
    // oxlint-disable-next-line effecttsgo/effect-fn-opportunity -- a constant does no work to trace
    recordError: () => Effect.succeed(false),
    // oxlint-disable-next-line effecttsgo/effect-fn-opportunity -- a constant does no work to trace
    setTier: () => Effect.succeed(OFF),
    flush: Effect.void,
    // oxlint-disable-next-line effecttsgo/effect-fn-opportunity -- a constant does no work to trace
    recordOwners: () => Effect.void,
    // oxlint-disable-next-line effecttsgo/effect-fn-opportunity -- a constant does no work to trace
    watchOwners: () => Effect.void,
  }),
);
