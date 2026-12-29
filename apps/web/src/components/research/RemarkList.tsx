import type { ResearchRemark } from "@t3tools/contracts/research";
import { T, useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import type { useRemarks } from "./remarks";

/** Every remark on the paper and its PDFs, open ones first. */
export function RemarkList({
  remarks: { remarks, put, remove },
  onOpen,
}: {
  readonly remarks: ReturnType<typeof useRemarks>;
  readonly onOpen: (remark: ResearchRemark) => void;
}) {
  const gt = useGT();
  if (remarks.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>
          No remarks yet. Select text in the paper or in a PDF to add one. The Orchestrator and the
          agents read them all.
        </T>
      </p>
    );
  }
  const newest = [...remarks].reverse();
  const ordered = [
    ...newest.filter((remark) => !remark.resolved),
    ...newest.filter((remark) => remark.resolved),
  ];
  return (
    <ul className="flex flex-col divide-y divide-border/60">
      {ordered.map((remark) => (
        <li
          key={remark.id}
          className={cn("flex flex-col gap-2 py-4 first:pt-0", remark.resolved && "opacity-60")}
        >
          <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
            <span className="min-w-0 truncate" dir="ltr">
              {remark.file.split("/").at(-1)}
              {remark.page === null ? null : ` · ${gt`Page ${{ number: String(remark.page) }}`}`}
            </span>
            {remark.resolved ? <T>Resolved</T> : null}
          </div>
          {remark.quote ? (
            <blockquote
              className="line-clamp-3 border-l-2 border-warning pl-3 text-sm text-muted-foreground"
              dir="auto"
            >
              {remark.quote}
            </blockquote>
          ) : null}
          {remark.note ? (
            <p className="text-sm whitespace-pre-wrap text-foreground" dir="auto">
              {remark.note}
            </p>
          ) : null}
          <div className="-ml-2 flex gap-1">
            <Button size="xs" variant="ghost-muted" onClick={() => onOpen(remark)}>
              <T>Open</T>
            </Button>
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={() => put({ ...remark, resolved: !remark.resolved })}
            >
              {remark.resolved ? gt`Reopen` : gt`Resolve`}
            </Button>
            <Button size="xs" variant="ghost-muted" onClick={() => remove(remark.id)}>
              <T>Delete</T>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
