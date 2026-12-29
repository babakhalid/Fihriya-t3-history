import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { UsersIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { usePaperRun } from "./usePaper";

/** The Team tab's icon, with a dot while the team works or waits for the researcher. */
export function TeamTabIcon({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly projectId: ProjectId | null;
}) {
  return (
    <>
      <UsersIcon className="size-3 shrink-0" />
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
  const { status } = usePaperRun(environmentId, projectId);
  if (status === "idle") return null;
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -top-0.5 -right-0.5 size-1.5 rounded-full",
        status === "decision" ? "bg-warning" : status === "paused" ? "bg-error" : "bg-primary",
      )}
    />
  );
}
