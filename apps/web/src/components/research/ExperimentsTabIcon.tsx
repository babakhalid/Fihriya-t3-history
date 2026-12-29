import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { FlaskConicalIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { experimentState } from "./experiments.logic";
import { useExperiments } from "./useExperiments";

const REFRESH_MS = 10_000;

/** The Experiments tab's icon, with a dot while one runs or waits for the researcher. */
export function ExperimentsTabIcon({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly projectId: ProjectId | null;
}) {
  return (
    <>
      <FlaskConicalIcon className="size-3 shrink-0" />
      {environmentId !== null && projectId !== null ? (
        <StatusDot environmentId={environmentId} projectId={projectId} />
      ) : null}
    </>
  );
}

function StatusDot({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const { data } = useExperiments(environmentId, projectId, REFRESH_MS);
  const states = data?.experiments.map(experimentState) ?? [];
  const waits = states.includes("approval");
  if (!waits && !states.includes("running")) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -top-0.5 -right-0.5 size-1.5 rounded-full",
        waits ? "bg-warning" : "bg-primary",
      )}
    />
  );
}
