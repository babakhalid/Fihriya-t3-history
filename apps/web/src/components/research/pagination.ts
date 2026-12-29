import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

import { observeResize } from "../../lib/observeResize";

// An A4 sheet in CSS pixels, with the margins of the printed page.
const MM = 96 / 25.4;
const TOP = 25 * MM;
const BOTTOM = 24 * MM;
const TEXT = 297 * MM - TOP - BOTTOM;
const WIDTH = 210 * MM;
/** The desk that shows between two sheets. */
const GAP = 24;
const SLACK = 40;
const SETTLED_AFTER_MS = 120;

/** A piece of the text that starts at `top` and ends at `bottom`, counted down one endless sheet. */
export interface Piece {
  readonly top: number;
  readonly bottom: number;
  /** Starts a page of its own, such as a chapter. */
  readonly opens: boolean;
  /** Belongs to what follows, such as a heading or the caption above a table. */
  readonly leads: boolean;
  /** Where a line that ends above `limit` could be followed by the next page. */
  readonly split: ((limit: number) => { readonly at: number; readonly top: number } | null) | null;
}

export interface PageBreak {
  /** The piece that the new page starts with or in. */
  readonly piece: number;
  /** The place inside the piece, when its lines are divided over two pages. */
  readonly at: number | null;
}

/** Divides the text over pages of `height`, as a word processor does. */
export function paginate(pieces: ReadonlyArray<Piece>, height: number): ReadonlyArray<PageBreak> {
  const breaks: PageBreak[] = [];
  let start = pieces[0]?.top ?? 0;
  for (let index = 0; index < pieces.length; index++) {
    const piece = pieces[index]!;
    if (piece.opens && piece.top > start + 1) {
      breaks.push({ piece: index, at: null });
      start = piece.top;
    }
    while (piece.bottom > start + height + 1) {
      const line = piece.split?.(start + height) ?? null;
      if (line !== null && line.top > start + 1) {
        breaks.push({ piece: index, at: line.at });
        start = line.top;
        continue;
      }
      let first = index;
      while (first > 0 && pieces[first - 1]!.leads && pieces[first - 1]!.top > start + 1) first--;
      // Taller than a page and nothing to divide it at: the page grows with it.
      if (pieces[first]!.top <= start + 1) break;
      breaks.push({ piece: first, at: null });
      start = pieces[first]!.top;
    }
  }
  return breaks;
}

const key = new PluginKey<DecorationSet>("paperPages");

/** The end of one sheet, the desk, and the start of the next. */
function sheetEdge(inline: boolean) {
  const edge = document.createElement(inline ? "span" : "div");
  edge.className = "paper-break";
  edge.contentEditable = "false";
  edge.setAttribute("aria-hidden", "true");
  edge.innerHTML = '<span><i class="paper-number"></i><b></b><i class="paper-header"></i></span>';
  return edge;
}

/** Where a block starts for the page: before the lists and quotations that it opens. */
function outerStart(doc: ProseMirrorNode, pos: number) {
  const place = doc.resolve(pos);
  let start = pos;
  for (let depth = place.depth; depth > 0 && place.index(depth) === 0; depth--) {
    start = place.before(depth);
  }
  return start;
}

class Pages {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly unwatch: () => void;
  private shown = "";

  constructor(private readonly view: EditorView) {
    this.unwatch = observeResize(view.dom, () => this.later());
  }

  update(view: EditorView, before: { readonly doc: ProseMirrorNode }) {
    if (!view.state.doc.eq(before.doc)) this.later();
  }

  destroy() {
    clearTimeout(this.timer);
    this.unwatch();
  }

  private later() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.lay(), SETTLED_AFTER_MS);
  }

  private lay() {
    const { view } = this;
    const sheet = view.dom.closest<HTMLElement>(".paper-page");
    // In the middle of composing a letter, the text must not move.
    if (sheet === null || view.isDestroyed || view.composing || sheet.offsetWidth === 0) return;
    const scroller = sheet.closest<HTMLElement>("[data-slot='scroll-area-viewport']");
    const scrolled = scroller?.scrollTop;

    sheet.dataset.measuring = "";
    const measured = this.measure(sheet);
    const breaks = paginate(measured, TEXT);
    delete sheet.dataset.measuring;

    const places = breaks.map(({ piece, at }) => ({
      pos: at ?? outerStart(view.state.doc, measured[piece]!.pos),
      inline: at !== null,
    }));
    const next = JSON.stringify(places);
    const decorated = key.getState(view.state)?.find().length ?? 0;
    if (next !== this.shown || decorated !== places.length) {
      this.shown = next;
      const { doc, tr } = view.state;
      view.dispatch(
        tr.setMeta("addToHistory", false).setMeta(
          key,
          DecorationSet.create(
            doc,
            places.map(({ pos, inline }, index) =>
              Decoration.widget(pos, () => sheetEdge(inline), {
                side: -1,
                key: `${index}:${pos}:${inline}`,
                ignoreSelection: true,
              }),
            ),
          ),
        ),
      );
    }
    this.fit(sheet);
    if (scroller !== null && scrolled !== undefined) scroller.scrollTop = scrolled;
  }

  /** The text as it runs when no page ends. */
  private measure(sheet: HTMLElement) {
    const { view } = this;
    const frame = sheet.getBoundingClientRect();
    const scale = frame.width / WIDTH;
    const down = (y: number) => (y - frame.top) / scale;
    const pieces: Array<Piece & { readonly pos: number }> = [];
    let chapters = 0;
    view.state.doc.descendants((node, pos, parent) => {
      if (!node.isTextblock && !node.isAtom) return true;
      const element = view.nodeDOM(pos);
      if (!(element instanceof HTMLElement)) return false;
      const box = element.getBoundingClientRect();
      const [top, bottom] = [down(box.top), down(box.bottom)];
      const heading = parent === view.state.doc && node.type.name === "heading";
      const chapter = heading && node.attrs.level === 2;
      if (chapter) chapters++;
      pieces.push({
        pos,
        top: pieces.length === 0 ? TOP : top,
        bottom,
        opens:
          chapter &&
          (sheet.dataset.chapters !== undefined ||
            (sheet.dataset.cover !== undefined && chapters === 1)),
        leads: heading || (node.isTextblock && isLabel(node)),
        split: node.isTextblock
          ? (limit) => this.line(node, pos, element, { top, bottom, limit }, down)
          : null,
      });
      return false;
    });
    return pieces;
  }

  /** The first line that would cross `limit`, with at least two lines left on both pages. */
  private line(
    node: ProseMirrorNode,
    pos: number,
    element: HTMLElement,
    {
      top,
      bottom,
      limit,
    }: { readonly top: number; readonly bottom: number; readonly limit: number },
    down: (y: number) => number,
  ) {
    const height = Number.parseFloat(getComputedStyle(element).lineHeight) || 18;
    const last = pos + node.nodeSize - 1;
    const box = (at: number) => this.view.coordsAtPos(at, 1);
    const end = Math.min(limit, bottom - 1.5 * height);
    let [low, high] = [pos + 1, last];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (down(box(middle).bottom) > end) high = middle;
      else low = middle + 1;
    }
    const start = down(box(low).top);
    return low >= last || start - top < 1.5 * height ? null : { at: low, top: start };
  }

  /** Makes every edge exactly as tall as it takes for the next page to start where it should. */
  private fit(sheet: HTMLElement) {
    const frame = sheet.getBoundingClientRect();
    const scale = frame.width / WIDTH;
    let start = TOP;
    let page = 1;
    for (const edge of sheet.querySelectorAll<HTMLElement>(".paper-break")) {
      const box = edge.getBoundingClientRect();
      const top = (box.top - frame.top) / scale;
      // The space after a last line may hang into the margin; only a tall table makes a page longer.
      const end = top > start + TEXT + SLACK ? top : start + TEXT;
      const next = end + BOTTOM + GAP + TOP;
      edge.style.height = `${next - top}px`;
      edge.style.setProperty("--inset", `${(frame.left - box.left) / scale}px`);
      // A cover carries no number.
      edge.querySelector(".paper-number")!.textContent =
        page === 1 && sheet.dataset.cover !== undefined ? "" : String(page);
      start = next;
      page++;
    }
    sheet.style.minHeight = `${start + TEXT + BOTTOM}px`;
    sheet.dataset.lastPage = String(page);
  }
}

/** A short line in bold alone, as captions of tables are written. */
const isLabel = (node: ProseMirrorNode) =>
  node.childCount === 1 &&
  node.textContent.length < 200 &&
  node.firstChild!.marks.some((mark) => mark.type.name === "bold");

/** Up and down go over the edge of a page: left to itself, the browser goes to the end of the text. */
function crossEdge(view: EditorView, event: KeyboardEvent): boolean {
  const down = event.key === "ArrowDown";
  if ((!down && event.key !== "ArrowUp") || event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  const { selection, doc } = view.state;
  if (!(selection instanceof TextSelection)) return false;
  // With a key held down, the browser's caret is a line ahead of what the editor knows.
  const shown = view.dom.ownerDocument.getSelection();
  if (!shown?.focusNode || !view.dom.contains(shown.focusNode)) return false;
  const at = view.posAtDOM(shown.focusNode, shown.focusOffset);
  const $at = doc.resolve(at);
  // Where a line wraps, only the letter after the caret says on which of the two lines it is.
  const wraps = $at.parentOffset < $at.parent.content.size;
  const caret = wraps ? view.coordsAtPos(at + 1, -1) : view.coordsAtPos(at);
  const line = caret.bottom - caret.top;
  const edge = [...view.dom.querySelectorAll<HTMLElement>(".paper-break")]
    .map((element) => element.getBoundingClientRect())
    .find((box) =>
      down
        ? box.top > caret.top && box.top - caret.bottom < line * 1.2
        : box.bottom < caret.bottom && caret.top - box.bottom < line * 1.2,
    );
  if (edge === undefined) return false;
  const scroller = view.dom.closest<HTMLElement>("[data-slot='scroll-area-viewport']");
  const room = scroller?.getBoundingClientRect();
  let top = down ? edge.bottom + line / 2 : edge.top - line / 2;
  // Only what is on the screen can be pointed at.
  if (scroller && room && (top + line > room.bottom || top - line < room.top)) {
    const before = scroller.scrollTop;
    scroller.scrollTop += top - (room.top + room.bottom) / 2;
    top -= scroller.scrollTop - before;
  }
  const found = view.posAtCoords({ left: caret.left, top });
  const crossed = found !== null && (down ? found.pos > at : found.pos < at);
  const whole = found !== null && found.inside >= 0 && doc.nodeAt(found.inside)?.isAtom === true;
  // A table or a figure is selected as a whole, also when the pointer lands in the space beside it.
  const beside = down ? $at.after(1) : $at.before(1);
  const next = whole
    ? NodeSelection.create(doc, found.inside)
    : crossed
      ? TextSelection.near(doc.resolve(found.pos), down ? 1 : -1)
      : Selection.findFrom(doc.resolve(beside), down ? 1 : -1);
  if (next === null) return false;
  view.dispatch(
    view.state.tr.setSelection(
      event.shiftKey ? TextSelection.between(selection.$anchor, next.$head) : next,
    ),
  );
  return true;
}

/** Shows the manuscript on sheets, and moves the text along while it is written. */
export const Pagination = Extension.create({
  name: "paperPages",
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (transaction, edges) =>
          (transaction.getMeta(key) as DecorationSet | undefined) ??
          edges.map(transaction.mapping, transaction.doc),
      },
      props: { decorations: (state) => key.getState(state), handleKeyDown: crossEdge },
      view: (view) => new Pages(view),
    }),
  ],
});
