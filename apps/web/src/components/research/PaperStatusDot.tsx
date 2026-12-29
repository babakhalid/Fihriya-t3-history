import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { usePaperRun } from "./usePaper";

/** Beside a paper: its team works, paused, or waits for the researcher. Nothing otherwise. */
export function PaperStatusDot({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const gt = useGT();
  const { status } = usePaperRun(environmentId, projectId);
  if (status === "idle") return null;
  return (
    <span
      role="img"
      aria-label={
        status === "decision"
          ? gt`Needs your decision`
          : status === "paused"
            ? gt`The team paused`
            : gt`The team is working`
      }
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        status === "decision" ? "bg-warning" : status === "paused" ? "bg-error" : "bg-primary",
      )}
    />
  );
}
