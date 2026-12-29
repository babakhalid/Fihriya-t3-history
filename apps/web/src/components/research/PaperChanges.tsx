import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ResearchVersion } from "@fihriya/contracts/research";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { formatDateTimeTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { PaperMarkdown, PaperPage } from "./PaperPage";
import { roundsOfPaper, trackChanges } from "./trackChanges";

interface Choice {
  readonly id: string;
  readonly label: string;
  readonly at: string | null;
  /** One version inside a round that has several. */
  readonly nested: boolean;
  /** Null for the text as it is now, and for the time before the first version. */
  readonly after: string | null;
  readonly before: string | null;
}

/** The whole paper with what one round changed marked in place, as tracked changes. */
export function PaperChanges({
  environmentId,
  projectId,
  cwd,
  contents,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly cwd: string;
  /** The manuscript as it is now. */
  readonly contents: string;
}) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const place = { environmentId, projectId, cwd };
  const sheet = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const history = useEnvironmentQuery(
    serverEnvironment.researchHistory({ environmentId, input: { projectId } }),
  );
  // The history follows the rounds; the researcher's own edits come in between.
  const refresh = useEffectEvent(history.refresh);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- edits are kept as versions outside this view, so opening it reads them again
  useEffect(() => refresh(), []);

  const version = (commit: string | null) =>
    commit === null
      ? null
      : serverEnvironment.researchVersion({ environmentId, input: { projectId, commit } });
  const rounds = roundsOfPaper(history.data?.versions ?? []);
  const newest = rounds[0]?.versions[0];
  const saved = useEnvironmentQuery(version(newest?.commit ?? null)).data?.contents;
  const label = (subject: ResearchVersion["subject"]) => subject.replace(/^R\d+: /, "");
  const choices: ReadonlyArray<Choice> = [
    // What is being written now has no version yet.
    ...(newest !== undefined && saved !== undefined && saved !== contents
      ? [
          {
            id: "now",
            label: gt`Being written now`,
            at: null,
            nested: false,
            after: null,
            before: newest.commit,
          },
        ]
      : []),
    ...rounds.flatMap(({ name, versions, base }) => [
      {
        id: name ?? "start",
        label: name === null ? gt`Before the first round` : gt`Round ${{ name }}`,
        at: versions[0]!.at,
        nested: false,
        after: versions[0]!.commit,
        before: base,
      },
      ...(versions.length > 1
        ? versions.map((one, index) => ({
            id: one.commit,
            label: label(one.subject),
            at: one.at,
            nested: true,
            after: one.commit,
            before: versions[index + 1]?.commit ?? base,
          }))
        : []),
    ]),
  ];
  const choice = choices.find(({ id }) => id === picked) ?? choices[0];
  const older = useEnvironmentQuery(version(choice?.before ?? null));
  const newer = useEnvironmentQuery(version(choice?.after ?? null));
  const before = choice?.before === null ? "" : older.data?.contents;
  const after = choice?.after === null ? contents : newer.data?.contents;
  const blocks = before === undefined || after === undefined ? null : trackChanges(before, after);
  const changed = blocks?.filter(({ kind }) => kind !== "same").length ?? 0;

  const go = (step: 1 | -1) => {
    const all = [...(sheet.current?.querySelectorAll<HTMLElement>("[data-change]") ?? [])];
    // The one being read is a little below the top of the view.
    const line = (sheet.current?.parentElement?.getBoundingClientRect().top ?? 0) + 120;
    const next =
      step === 1
        ? all.find((element) => element.getBoundingClientRect().top > line + 4)
        : all.findLast((element) => element.getBoundingClientRect().top < line - 4);
    next?.scrollIntoView({ block: "start" });
  };

  const problem = history.error ?? older.error ?? newer.error;
  return (
    <div ref={sheet} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2">
        <Select value={choice?.id ?? ""} onValueChange={(value) => setPicked(value || null)}>
          <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={gt`Version`}>
            <SelectValue>{choice?.label ?? ""}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {choices.map((one) => (
              <SelectItem key={one.id} value={one.id} label={one.label}>
                <span className="flex min-w-0 items-baseline justify-between gap-4">
                  <span className={one.nested ? "truncate pl-4" : "truncate"} dir="auto">
                    {one.label}
                  </span>
                  {one.at === null ? null : (
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formatDateTimeTimestamp(one.at, timestampFormat)}
                    </span>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <span role="status" className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">
          {blocks === null
            ? ""
            : changed === 1
              ? gt`1 passage changed`
              : gt`${{ count: changed }} passages changed`}
        </span>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Previous change`}
          disabled={changed === 0}
          onClick={() => go(-1)}
        >
          <ChevronUpIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Next change`}
          disabled={changed === 0}
          onClick={() => go(1)}
        >
          <ChevronDownIcon />
        </Button>
      </div>
      {blocks === null ? (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {problem ?? gt`Reading the changes…`}
        </p>
      ) : (
        <PaperPage environmentId={environmentId} cwd={cwd}>
          {blocks.map((block) => (
            <div
              key={block.id}
              {...(block.kind === "same" ? {} : { "data-change": block.kind })}
              className="scroll-mt-28"
            >
              <PaperMarkdown text={block.markdown} {...place} />
            </div>
          ))}
        </PaperPage>
      )}
    </div>
  );
}
