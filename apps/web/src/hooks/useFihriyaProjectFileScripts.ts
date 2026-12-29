import type { EnvironmentId } from "@fihriya/contracts/baseSchemas";
import {
  FIHRIYA_PROJECT_FILE_NAME,
  type FihriyaProjectFile,
  type FihriyaProjectFileScript,
} from "@fihriya/contracts/fihriyaProjectFile";
import { parseFihriyaProjectFile } from "@fihriya/shared/fihriyaProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<FihriyaProjectFileScript> = [];

export interface FihriyaProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: FihriyaProjectFile | null;
  scripts: ReadonlyArray<FihriyaProjectFileScript>;
  refresh: () => void;
}

export function useFihriyaProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): FihriyaProjectFileState {
  const query = useProjectFileQuery(
    environmentId,
    cwd ?? "",
    FIHRIYA_PROJECT_FILE_NAME,
    cwd !== null,
  );
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  const refresh = query.refresh;
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
      refresh,
    } as const;
  }
  const file = parseFihriyaProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS, refresh } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS, refresh } as const;
}
