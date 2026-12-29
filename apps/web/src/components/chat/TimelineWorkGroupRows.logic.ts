import { toServerClock } from "@fihriya/client-runtime/clock";
import type { EnvironmentId } from "@fihriya/contracts/baseSchemas";
import { formatWholeSecondsDuration } from "@fihriya/shared/orchestrationTimingCopy";
import type { M } from "gt-react";

export function formatWorkingTimerNow(
  startIso: string,
  environmentId: EnvironmentId,
  m: M,
): string {
  const startedAtMs = Date.parse(startIso);
  return formatWholeSecondsDuration(toServerClock(environmentId, Date.now()) - startedAtMs, m);
}
