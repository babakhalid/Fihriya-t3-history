import type { EnvironmentId } from "@fihriya/contracts/baseSchemas";
import type { ProjectReadFileResult } from "@fihriya/contracts/project";
import {
  FIHRIYA_PROJECT_FILE_NAME,
  type FihriyaProjectFile,
} from "@fihriya/contracts/fihriyaProjectFile";
import { parseFihriyaProjectFile } from "@fihriya/shared/fihriyaProjectFile";
import { executeAtomQuery } from "@fihriya/client-runtime/state/runtime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

function toFihriyaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  result: ProjectReadFileResult | null,
): FihriyaProjectFile | null {
  const data = resolveProjectFileQueryData(
    environmentId,
    workspaceRoot,
    FIHRIYA_PROJECT_FILE_NAME,
    result,
  );
  if (data === null || data.exists === false || data.truncated) return null;
  return parseFihriyaProjectFile(data.contents);
}

// Matches the destination read bound used when a draft changes project or machine.
const REFRESH_WAIT_MS = 5_000;

export async function readFihriyaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  signal?: AbortSignal,
): Promise<FihriyaProjectFile | null> {
  const query = getProjectFileQueryAtom(environmentId, workspaceRoot, FIHRIYA_PROJECT_FILE_NAME);
  const current = appAtomRegistry.get(query);
  // A refresh that fails, or stalls on a reconnecting host, keeps the last file read.
  const lastRead = Option.getOrNull(AsyncResult.value(current));
  const refreshWait = AbortSignal.timeout(REFRESH_WAIT_MS);
  const result = await executeAtomQuery(appAtomRegistry, query, {
    // This read settles on a cached failure and unmounts before revalidate-on-mount can retry it.
    refresh: AsyncResult.isFailure(current) && !current.waiting,
    reportDefect: false,
    reportFailure: false,
    signal:
      lastRead === null ? signal : AbortSignal.any(signal ? [signal, refreshWait] : [refreshWait]),
  });
  return toFihriyaProjectFile(
    environmentId,
    workspaceRoot,
    result._tag === "Success" ? result.value : lastRead,
  );
}

/** The project's settled fihriya.project.json, or `undefined` while none has loaded or a refresh is in flight. */
export function peekFihriyaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): FihriyaProjectFile | null | undefined {
  const result = appAtomRegistry.get(
    getProjectFileQueryAtom(environmentId, workspaceRoot, FIHRIYA_PROJECT_FILE_NAME),
  );
  return AsyncResult.isSuccess(result) && !result.waiting
    ? toFihriyaProjectFile(environmentId, workspaceRoot, result.value)
    : undefined;
}
