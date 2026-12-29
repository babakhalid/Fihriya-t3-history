import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@fihriya/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ScopedThreadRef } from "@fihriya/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useRightPanelStore } from "../../rightPanelStore";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { buildThreadRouteParams } from "../../threadRoutes";
import { latestChat, paperRuns } from "./research.logic";
import { usePapers } from "./usePaper";

/** The first visit to a paper's chat shows the paper and its team beside it. */
function showPaperBeside(threadRef: ScopedThreadRef) {
  const { byThreadKey, open } = useRightPanelStore.getState();
  if (byThreadKey[scopedThreadKey(threadRef)] !== undefined) return;
  open(threadRef, "experiments");
  open(threadRef, "team");
  open(threadRef, "paper");
}

/** Goes to the paper's latest chat, or starts its first one, as soon as the project is known here. */
export function PaperChat({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const newThread = useNewThreadHandler();
  const known = useProjects().some(
    (project) => project.environmentId === environmentId && project.id === projectId,
  );
  const latest = latestChat(useVisibleThreadShells(), environmentId, projectId);
  const live = useEnvironmentQuery(serverEnvironment.workflowsLive({ environmentId, input: {} }));
  const papers = usePapers(environmentId);
  const paper = papers.data?.papers.find((listed) => listed.projectId === projectId)?.paper;
  const ready =
    known &&
    (live.isSuccess || live.error !== null) &&
    (paper !== undefined || papers.error !== null);
  const opened = useRef(false);

  const open = useEffectEvent(async () => {
    if (opened.current) return;
    opened.current = true;
    if (latest !== undefined) {
      const threadRef = scopeThreadRef(environmentId, latest.id);
      showPaperBeside(threadRef);
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
        replace: true,
      });
      return;
    }
    const started = paperRuns(live.data?.runs ?? [], projectId).length > 0;
    const draft = await newThread(scopeProjectRef(environmentId, projectId), {
      replace: true,
      prompt: started
        ? gt`Catch me up: what has the team done so far, and what should we do next?`
        : paper?.underReview
          ? gt`Review the paper I uploaded.`
          : gt`Start the first round: write the protocol and find the key sources.`,
    });
    if (draft === null) opened.current = false;
    else showPaperBeside(scopeThreadRef(environmentId, draft.threadId));
  });
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- a paper's address leads to its chat, which can open only once the project has synced
  useEffect(() => {
    if (ready) void open();
  }, [ready]);
  return null;
}
