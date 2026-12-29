import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import ChatMarkdown from "../ChatMarkdown";
import { useProjectFileQuery } from "../files/projectFilesQueryState";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { PaperChanges } from "./PaperChanges";
import { PaperEditor } from "./PaperEditor";
import { PaperPreview } from "./PaperPreview";
import { RemarkList } from "./RemarkList";
import { useRemarks, useRemarkTarget } from "./remarks";
import { teamWork } from "./research.logic";
import { usePaperRounds, usePaperRun, usePapers } from "./usePaper";

const REFRESH_MS = 3_000;

const DOCUMENTS = ["paper", "preview", "changes", "remarks", "evidence", "sources"] as const;
type PaperDocument = (typeof DOCUMENTS)[number];
const FILES = {
  paper: "paper/paper.md",
  evidence: "evidence/ledger.md",
  sources: "library/sources.md",
} as const;

const isDocument = (value: unknown): value is PaperDocument =>
  DOCUMENTS.some((document) => document === value);

/** The paper beside its chat: written here by the researcher, and followed while the agents write. */
export function PaperPanel({
  environmentId,
  projectId,
  onOpenFile,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly onOpenFile: (relativePath: string) => void;
}) {
  const gt = useGT();
  const [document, setDocument] = useState<PaperDocument>("paper");
  const listing = usePapers(environmentId).data?.papers.find(
    (candidate) => candidate.projectId === projectId,
  );
  const live = usePaperRun(environmentId, projectId).status === "working";
  const authorWrites =
    teamWork(usePaperRounds(environmentId, projectId)).author.status === "working";
  const remarks = useRemarks(environmentId, projectId);
  const openRemarks = remarks.remarks.filter((remark) => !remark.resolved).length;
  const names: Record<PaperDocument, string> = {
    paper: gt`Paper`,
    preview: gt`Preview`,
    changes: gt`Changes`,
    remarks: gt`Remarks`,
    evidence: gt`Evidence`,
    sources: gt`Sources`,
  };
  if (listing === undefined) return null;
  const cwd = listing.workspaceRoot;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="@container shrink-0 border-b border-border/60 p-2">
        <ToggleGroup
          className="mx-auto hidden @lg:flex"
          value={[document]}
          onValueChange={([next]) => {
            if (isDocument(next)) setDocument(next);
          }}
          aria-label={gt`Document`}
        >
          {DOCUMENTS.map((name) => (
            <Toggle key={name} value={name}>
              {names[name]}
              {name === "remarks" && openRemarks > 0 ? (
                <span className="text-xs text-muted-foreground tabular-nums">{openRemarks}</span>
              ) : null}
            </Toggle>
          ))}
        </ToggleGroup>
        {/* The same choice where the names do not fit beside each other. */}
        <div className="@lg:hidden">
          <Select
            value={document}
            onValueChange={(next) => {
              if (isDocument(next)) setDocument(next);
            }}
          >
            <SelectTrigger size="sm" className="w-full" aria-label={gt`Document`}>
              <SelectValue>{names[document]}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {DOCUMENTS.map((name) => (
                <SelectItem key={name} value={name}>
                  {names[name]}
                  {name === "remarks" && openRemarks > 0 ? ` (${openRemarks})` : ""}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      </div>
      {document === "paper" || document === "preview" || document === "changes" ? (
        <Manuscript
          view={document}
          environmentId={environmentId}
          projectId={projectId}
          cwd={cwd}
          live={live}
          authorWrites={authorWrites}
          remarks={remarks}
        />
      ) : document === "remarks" ? (
        <Page>
          <RemarkList
            remarks={remarks}
            onOpen={(remark) => {
              if (remark.file === FILES.paper) return setDocument("paper");
              if (remark.page !== null) {
                useRemarkTarget.getState().show({ file: remark.file, page: remark.page });
              }
              onOpenFile(remark.file);
            }}
          />
        </Page>
      ) : (
        <PaperFile
          key={document}
          environmentId={environmentId}
          projectId={projectId}
          cwd={cwd}
          path={FILES[document]}
          live={live}
        />
      )}
    </div>
  );
}

/** The manuscript to write in, as its printed pages, or with its changes marked. */
function Manuscript({
  view,
  environmentId,
  projectId,
  cwd,
  live,
  authorWrites,
  remarks,
}: {
  readonly view: "paper" | "preview" | "changes";
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly live: boolean;
  readonly authorWrites: boolean;
  readonly remarks: ReturnType<typeof useRemarks>;
}) {
  const file = useProjectFileQuery(environmentId, cwd, FILES.paper);
  useFollow(live, file.refresh);
  if (file.data === null) {
    return (
      <Page>
        <Note>{file.error ?? <T>Opening the document…</T>}</Note>
      </Page>
    );
  }
  const { contents } = file.data;
  if (view === "preview") {
    return <PaperPreview environmentId={environmentId} projectId={projectId} contents={contents} />;
  }
  if (view === "changes") {
    return (
      <PaperChanges
        environmentId={environmentId}
        projectId={projectId}
        cwd={cwd}
        contents={contents}
      />
    );
  }
  return (
    <PaperEditor
      environmentId={environmentId}
      projectId={projectId}
      cwd={cwd}
      file={FILES.paper}
      contents={contents}
      changedOnDisk={file.changedOnDisk}
      locked={authorWrites}
      remarks={remarks}
    />
  );
}

function useFollow(live: boolean, refresh: () => void) {
  const read = useEffectEvent(refresh);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- agents write files outside the app, so an open document is read again while they work
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => read(), REFRESH_MS);
    return () => {
      clearInterval(timer);
      // The last words come in between two reads.
      read();
    };
  }, [live]);
}

function PaperFile({
  environmentId,
  projectId,
  cwd,
  path,
  live,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly path: string;
  readonly live: boolean;
}) {
  const file = useEnvironmentQuery(
    projectEnvironment.readFile({ environmentId, input: { cwd, relativePath: path } }),
  );
  useFollow(live, file.refresh);
  return (
    <Page>
      {file.data === null ? (
        <Note>{file.error ?? <T>Opening the document…</T>}</Note>
      ) : (
        <ChatMarkdown
          math
          text={file.data.contents}
          cwd={cwd}
          environmentId={environmentId}
          projectId={projectId}
        />
      )}
    </Page>
  );
}

function Page({ children }: { readonly children: React.ReactNode }) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="mx-auto w-full max-w-3xl px-6 py-8">{children}</div>
    </ScrollArea>
  );
}

function Note({ children }: { readonly children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
