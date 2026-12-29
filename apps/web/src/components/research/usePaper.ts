import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ProjectEntry } from "@fihriya/contracts/project";
import type { WorkflowQuestion, WorkflowRun } from "@fihriya/contracts/workflow";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Option from "effect/Option";

import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { paperRuns, paperStatus, roundsOf } from "./research.logic";

const NO_RUNS: {
  readonly runs: ReadonlyArray<WorkflowRun>;
  readonly questions: ReadonlyArray<WorkflowQuestion>;
} = { runs: [], questions: [] };

const liveRunsAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) =>
    Option.getOrElse(
      AsyncResult.value(get(serverEnvironment.workflowsLive({ environmentId, input: {} }))),
      () => NO_RUNS,
    ),
  ),
);

export function usePapers(environmentId: EnvironmentId) {
  return useEnvironmentQuery(serverEnvironment.researchPapers({ environmentId, input: {} }));
}

/** The newest run of a paper's review loop, its open question, and what that adds up to. */
export function usePaperRun(environmentId: EnvironmentId, projectId: ProjectId) {
  const { runs, questions } = useAtomValue(liveRunsAtom(environmentId));
  const run = paperRuns(runs, projectId)[0];
  const question = questions.find((candidate) => candidate.runId === run?.runId);
  return { run, question, status: paperStatus(run, question !== undefined) };
}

/** The rounds of the team's latest run, newest first. */
export function usePaperRounds(environmentId: EnvironmentId, projectId: ProjectId) {
  const { run } = usePaperRun(environmentId, projectId);
  const detail = useEnvironmentQuery(
    run === undefined
      ? null
      : serverEnvironment.workflowRun({ environmentId, input: { runId: run.runId } }),
  );
  return roundsOf(detail.data?.steps ?? [], run?.status);
}

/** Whether a project is a paper, so its chats get the Paper and Team tabs. */
export function useIsPaper(environmentId: EnvironmentId, projectId: ProjectId | undefined) {
  const papers = usePapers(environmentId).data?.papers;
  return projectId !== undefined && papers?.some((paper) => paper.projectId === projectId) === true;
}

const SOURCE_FILES = "library/files";

/**
 * A paper's downloaded sources whose names match. Git ignores them, so they never reach GitHub, and
 * Fihriya's own file search leaves ignored files out.
 * shortcut: files directly in the folder only; list its subfolders too once the librarian makes any.
 */
export function usePaperSourceFiles(
  environmentId: EnvironmentId,
  cwd: string,
  query: string,
): ReadonlyArray<ProjectEntry> {
  const isPaper = usePapers(environmentId).data?.papers.some(
    ({ workspaceRoot }) => workspaceRoot === cwd,
  );
  const listing = useEnvironmentQuery(
    isPaper && query !== ""
      ? projectEnvironment.listEntries({
          environmentId,
          input: { cwd, directoryPath: SOURCE_FILES },
        })
      : null,
  );
  const wanted = query.toLowerCase();
  return (listing.data?.entries ?? []).filter((entry) => entry.path.toLowerCase().includes(wanted));
}
