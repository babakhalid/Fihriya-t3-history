import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ReactNode } from "react";

import { FileRemarksContext, useRemarks } from "./remarks";
import { useIsPaper } from "./usePaper";

/** Lets a viewer take remarks on a file of a paper. Files of other projects take none. */
export function FileRemarks({
  environmentId,
  projectId,
  file,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | undefined;
  readonly file: string;
  readonly children: ReactNode;
}) {
  const isPaper = useIsPaper(environmentId, projectId);
  const remarks = useRemarks(environmentId, isPaper ? projectId : undefined);
  return (
    <FileRemarksContext value={isPaper ? { ...remarks, file } : null}>
      {children}
    </FileRemarksContext>
  );
}
