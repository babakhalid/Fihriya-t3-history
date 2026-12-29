import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { squashAtomCommandFailure } from "@fihriya/client-runtime/state/runtime";
import { useEffect, useEffectEvent } from "react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";

/** Reads something again and again while it is on the screen, and never when the time is null. */
export function useRepeated(refresh: () => void, everyMs: number | null) {
  const read = useEffectEvent(refresh);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- agents and programs write files outside the app
  useEffect(() => {
    if (everyMs === null) return;
    const timer = setInterval(() => read(), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
}

/** The paper's experiments, followed while they are shown. */
export function useExperiments(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  everyMs: number,
) {
  const query = useEnvironmentQuery(
    serverEnvironment.researchExperiments({ environmentId, input: { projectId } }),
  );
  useRepeated(query.refresh, everyMs);
  return query;
}

type Failed = { readonly _tag: "Failure" } & Parameters<typeof squashAtomCommandFailure>[0];

export const failureText = (result: Failed) => {
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : undefined;
};
