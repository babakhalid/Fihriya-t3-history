import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { LAYOUT_FILE, looks, PaperLayout } from "@t3tools/shared/paperLayout";
import { T } from "gt-react";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { CSSProperties, ReactNode } from "react";

import { useAssetUrlState } from "../../assets/assetUrls";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import ChatMarkdown from "../ChatMarkdown";
import { ScrollArea } from "../ui/scroll-area";

const decodeLayout = Schema.decodeUnknownOption(Schema.fromJsonString(PaperLayout));

/** A white page in the look the paper is exported with. */
export function PaperPage({
  environmentId,
  cwd,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly children: ReactNode;
}) {
  const file = useEnvironmentQuery(
    projectEnvironment.readFile({ environmentId, input: { cwd, relativePath: LAYOUT_FILE } }),
  );
  // Most papers have no such file, and one that cannot be read must not hide the paper.
  // The text is laid out once, when it is known how.
  if (file.data === null && file.error === null) return null;
  const layout = Option.getOrElse(decodeLayout(file.data?.contents), (): PaperLayout => ({}));
  const look = looks(layout);
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="paper-desk @container p-3">
        <div
          className="paper-page"
          lang={layout.language}
          data-justify={look.justify || undefined}
          data-cover={look.cover || undefined}
          data-chapters={look.chapterPages || undefined}
          data-numbered={look.pageNumbers || undefined}
          style={
            {
              "--paper-font": `"${look.font}"`,
              "--paper-size": `${look.size}pt`,
              "--paper-line": look.line,
              "--paper-accent": look.accent,
              "--paper-headings": look.headings,
              "--paper-table-head": look.tableHead,
              "--paper-header": JSON.stringify(look.header),
            } as CSSProperties
          }
        >
          {look.cover && (layout.logo || layout.coverLabel) ? (
            <header className="paper-cover">
              {layout.logo ? (
                <Picture environmentId={environmentId} cwd={cwd} source={layout.logo} caption="" />
              ) : null}
              {layout.coverLabel ? <p>{layout.coverLabel}</p> : null}
            </header>
          ) : null}
          {children}
        </div>
      </div>
    </ScrollArea>
  );
}

/** A piece of the manuscript as it looks on the page. */
export function PaperMarkdown({
  text,
  cwd,
  ...place
}: {
  readonly text: string;
  readonly cwd: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const [, caption, source] = /^\s*!\[([^\]]*)\]\(<?([^)>]+?)>?\)\s*$/.exec(text) ?? [];
  return caption === undefined || source === undefined ? (
    <ChatMarkdown math text={text} cwd={cwd} {...place} />
  ) : (
    <Picture environmentId={place.environmentId} cwd={cwd} source={source} caption={caption} />
  );
}

/** A picture alone on its line, with the text it carries as the caption. */
function Picture({
  environmentId,
  cwd,
  source,
  caption,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly source: string;
  readonly caption: string;
}) {
  const online = /^https?:/.test(source);
  const file = useAssetUrlState(
    environmentId,
    online
      ? null
      : {
          _tag: "draft-workspace-file",
          cwd,
          path: source.startsWith("paper/") ? source : `paper/${source.replace(/^\.\//, "")}`,
        },
  );
  const src = online ? source : file._tag === "Success" ? file.url : null;
  return (
    <figure>
      {src !== null ? (
        <img src={src} alt={caption} />
      ) : file._tag === "Failure" ? (
        <p className="text-muted-foreground">
          <T>This picture cannot be found:</T> {source}
        </p>
      ) : null}
      {caption === "" ? null : <figcaption>{caption}</figcaption>}
    </figure>
  );
}
