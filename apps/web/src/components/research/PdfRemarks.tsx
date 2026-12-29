import type { ResearchRemark } from "@fihriya/contracts/research";
import { type RefObject, use, useEffect, useEffectEvent, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "../../lib/utils";
import { type Box, isInBox, selectionBoxes } from "./remarkBoxes";
import { type RemarkAnchor, RemarkPopup } from "./RemarkPopup";
import { FileRemarksContext, type RemarkDraft, useRemarkTarget } from "./remarks";

function Boxes({ boxes, noted }: { readonly boxes: ReadonlyArray<Box>; readonly noted: boolean }) {
  return boxes.map(([left, top, width, height]) => (
    <span
      key={`${left}/${top}`}
      aria-hidden
      className={cn(
        "pointer-events-none absolute mix-blend-multiply",
        noted ? "border-b-2 border-warning bg-warning/25" : "bg-warning/20",
      )}
      style={{
        left: `${left * 100}%`,
        top: `${top * 100}%`,
        width: `${width * 100}%`,
        height: `${height * 100}%`,
      }}
    />
  ));
}

/** The researcher's marks on one page, counted from 1. */
export function PdfPageRemarks({ page }: { readonly page: number }) {
  const open = use(FileRemarksContext);
  return open?.remarks
    .filter((remark) => remark.file === open.file && remark.page === page && !remark.resolved)
    .map((remark) => (
      <Boxes key={remark.id} boxes={remark.boxes} noted={remark.note.trim() !== ""} />
    ));
}

type Writing = {
  readonly anchor: RemarkAnchor;
  readonly page: HTMLElement;
} & (
  | { readonly remark: ResearchRemark; readonly draft?: undefined }
  | { readonly draft: RemarkDraft; readonly remark?: undefined }
);

/** Lets the researcher mark text in a PDF: select it to add a remark, click a mark to change it. */
export function PdfRemarkTool({
  pages,
  onShowPage,
}: {
  /** Holds the pages, each with `data-pdf-page`. */
  readonly pages: RefObject<HTMLElement | null>;
  readonly onShowPage: (index: number) => void;
}) {
  const open = use(FileRemarksContext);
  const [writing, setWriting] = useState<Writing | null>(null);

  const read = useEffectEvent((event: PointerEvent) => {
    if (open === null) return;
    const host = pages.current;
    const selection = host?.ownerDocument.getSelection();
    if (!host || !selection || !(event.target instanceof Element)) return;
    if (selection.isCollapsed || selection.toString().trim() === "") {
      const page = event.target.closest<HTMLElement>("[data-pdf-page]");
      if (page === null) return;
      const frame = page.getBoundingClientRect();
      const x = (event.clientX - frame.left) / frame.width;
      const y = (event.clientY - frame.top) / frame.height;
      const remark = open.remarks.find(
        (candidate) =>
          candidate.file === open.file &&
          !candidate.resolved &&
          candidate.page === Number(page.dataset.pdfPage) &&
          candidate.boxes.some((box) => isInBox(box, x, y)),
      );
      if (remark === undefined) return;
      const at = new DOMRect(event.clientX, event.clientY, 0, 0);
      setWriting({ page, remark, anchor: { getBoundingClientRect: () => at } });
      return;
    }
    const range = selection.getRangeAt(0);
    if (!host.contains(range.commonAncestorContainer)) return;
    const start =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    // A selection over two pages marks what is on the first.
    const page = start?.closest<HTMLElement>("[data-pdf-page]");
    if (!page) return;
    const boxes = selectionBoxes([...range.getClientRects()], page.getBoundingClientRect());
    if (boxes.length === 0) return;
    const last = boxes.at(-1)!;
    setWriting({
      page,
      draft: {
        file: open.file,
        page: Number(page.dataset.pdfPage),
        quote: selection.toString().replace(/\s+/g, " ").trim().slice(0, 8000),
        boxes,
      },
      anchor: {
        // Read each time, so the popup follows the page when it scrolls.
        getBoundingClientRect: () => {
          const frame = page.getBoundingClientRect();
          return new DOMRect(
            frame.left + last[0] * frame.width,
            frame.top + last[1] * frame.height,
            last[2] * frame.width,
            last[3] * frame.height,
          );
        },
      },
    });
  });
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- pdf.js owns the text, so a selection in it is read from the page when the pointer is released
  useEffect(() => {
    const host = pages.current;
    if (host === null) return;
    // The browser settles the selection after the event.
    const onUp = (event: PointerEvent) => void setTimeout(() => read(event), 0);
    host.addEventListener("pointerup", onUp);
    return () => host.removeEventListener("pointerup", onUp);
  }, [pages]);

  const { target, show } = useRemarkTarget();
  const wanted = target !== null && target.file === open?.file ? target.page : null;
  const showPage = useEffectEvent(onShowPage);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- the remarks list asks from outside for the page to scroll to
  useEffect(() => {
    if (wanted === null) return;
    showPage(wanted - 1);
    show(null);
  }, [show, wanted]);

  if (open === null || writing === null) return null;
  const { remark, draft } = writing;
  return (
    <>
      {draft ? createPortal(<Boxes boxes={draft.boxes} noted={false} />, writing.page) : null}
      <RemarkPopup
        key={remark?.id ?? `${draft?.page}/${draft?.boxes.join()}`}
        anchor={writing.anchor}
        remark={remark}
        onSave={(note) => (remark ? open.put({ ...remark, note }) : open.add(draft!, note))}
        onResolve={remark ? () => open.put({ ...remark, resolved: !remark.resolved }) : undefined}
        onDelete={remark ? () => open.remove(remark.id) : undefined}
        onClose={() => setWriting(null)}
      />
    </>
  );
}
