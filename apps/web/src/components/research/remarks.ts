import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ResearchRemark } from "@fihriya/contracts/research";
import { squashAtomCommandFailure } from "@fihriya/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { createContext } from "react";
import { create } from "zustand";

import { randomUUID } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { toastManager } from "../ui/toast";
import type { Box } from "./remarkBoxes";

const NONE: ReadonlyArray<ResearchRemark> = [];

/** A remark being written: what it is about, before it has a note. */
export interface RemarkDraft {
  readonly file: string;
  readonly page: number | null;
  readonly quote: string;
  readonly boxes: ReadonlyArray<Box>;
}

/** The researcher's remarks on a paper. Every one reaches the orchestrator and the agents. */
export function useRemarks(environmentId: EnvironmentId, projectId: ProjectId | undefined) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    projectId === undefined
      ? null
      : serverEnvironment.researchRemarks({ environmentId, input: { projectId } }),
  );
  const putRemark = useAtomCommand(serverEnvironment.putResearchRemark, { reportFailure: false });
  const deleteRemark = useAtomCommand(serverEnvironment.deleteResearchRemark, {
    reportFailure: false,
  });
  const settle = (result: Awaited<ReturnType<typeof putRemark>>) => {
    query.refresh();
    if (result._tag === "Success") return;
    const error = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title: gt`The remark was not saved`,
      ...(error instanceof Error ? { description: error.message } : {}),
    });
  };
  const put = (remark: ResearchRemark) => {
    if (projectId === undefined) return;
    void putRemark({ environmentId, input: { projectId, remark } }).then(settle);
  };
  return {
    remarks: query.data?.remarks ?? NONE,
    error: query.error,
    put,
    add: (draft: RemarkDraft, note: string) =>
      put({
        id: randomUUID(),
        ...draft,
        note,
        createdAt: new Date().toISOString(),
        resolved: false,
      }),
    remove: (id: string) => {
      if (projectId === undefined) return;
      void deleteRemark({ environmentId, input: { projectId, id } }).then(settle);
    },
  };
}

/** The remarks of the file that is open, for a viewer that lets the researcher mark it up. */
export const FileRemarksContext = createContext<
  (ReturnType<typeof useRemarks> & { readonly file: string }) | null
>(null);

/** The PDF page a remark in the list asks its viewer to show. The viewer clears it. */
export const useRemarkTarget = create<{
  readonly target: { readonly file: string; readonly page: number } | null;
  readonly show: (target: { readonly file: string; readonly page: number } | null) => void;
}>((set) => ({ target: null, show: (target) => set({ target }) }));
