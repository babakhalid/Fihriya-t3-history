import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { FileTextIcon, PlusIcon } from "lucide-react";

import { composerDraftHasUserContent, useComposerDraftStore } from "../../composerDraftStore";
import { useVisibleThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { PaperStatusDot } from "./PaperStatusDot";
import { latestChat } from "./research.logic";
import { usePapers } from "./usePaper";

/** The head of the chats: a way to start a paper, and the papers that have no chat below yet. */
export function SidebarPapers() {
  const environmentId = usePrimaryEnvironmentId();
  return environmentId === null ? null : <Papers environmentId={environmentId} />;
}

function Papers({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  const papers = usePapers(environmentId).data?.papers ?? [];
  const threads = useVisibleThreadShells();
  // An unsent message has a card of its own in the list, like a chat. Joined, so typing in it does
  // not render this again.
  const drafted = useComposerDraftStore((store) =>
    Object.entries(store.draftThreadsByThreadKey)
      .filter(
        ([key, session]) =>
          session.promotedTo == null && composerDraftHasUserContent(store.draftsByThreadKey[key]),
      )
      .map(([, session]) => session.projectId)
      .join("\n"),
  ).split("\n");
  const withoutChat = papers.filter(
    ({ projectId }) =>
      latestChat(threads, environmentId, projectId) === undefined && !drafted.includes(projectId),
  );
  return (
    <SidebarGroup>
      <div className="flex h-8 items-center justify-between pl-2">
        <h2 className="text-xs font-medium text-sidebar-muted-foreground">
          <T>Papers</T>
        </h2>
        <SidebarHeaderIconButton
          label={gt`New paper`}
          onClick={() => void navigate({ to: "/papers/new" })}
        >
          <PlusIcon />
        </SidebarHeaderIconButton>
      </div>
      {withoutChat.length === 0 ? null : (
        <SidebarMenu>
          {withoutChat.map(({ projectId, paper }) => (
            <SidebarMenuItem key={projectId}>
              <SidebarMenuButton
                onClick={() =>
                  void navigate({
                    to: "/papers/$environmentId/$projectId",
                    params: { environmentId, projectId },
                  })
                }
              >
                <FileTextIcon />
                <span className="min-w-0 flex-1 truncate" dir="auto">
                  {paper.title}
                </span>
                <PaperStatusDot environmentId={environmentId} projectId={projectId} />
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      )}
    </SidebarGroup>
  );
}
