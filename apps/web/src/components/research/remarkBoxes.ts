export type Box = readonly [left: number, top: number, width: number, height: number];
type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

const width = (rect: Rect) => rect.right - rect.left;
const height = (rect: Rect) => rect.bottom - rect.top;

/**
 * What a selection covers on a page, as fractions of it, so it stays in place at any zoom. A PDF
 * gives one rectangle for each run of text; the ones on the same line become one box.
 */
export function selectionBoxes(rects: ReadonlyArray<Rect>, page: Rect): ReadonlyArray<Box> {
  const lines: Array<{ left: number; top: number; right: number; bottom: number }> = [];
  for (const rect of rects) {
    const inside = {
      left: Math.max(rect.left, page.left),
      top: Math.max(rect.top, page.top),
      right: Math.min(rect.right, page.right),
      bottom: Math.min(rect.bottom, page.bottom),
    };
    if (width(inside) < 1 || height(inside) < 1) continue;
    const middle = (inside.top + inside.bottom) / 2;
    // A gap wider than a few letters is another column.
    const line = lines.find(
      (candidate) =>
        middle > candidate.top &&
        middle < candidate.bottom &&
        inside.left - candidate.right < 2 * height(candidate) &&
        candidate.left - inside.right < 2 * height(candidate),
    );
    if (line === undefined) lines.push(inside);
    else {
      line.left = Math.min(line.left, inside.left);
      line.top = Math.min(line.top, inside.top);
      line.right = Math.max(line.right, inside.right);
      line.bottom = Math.max(line.bottom, inside.bottom);
    }
  }
  const share = (value: number) => Math.round(value * 1e5) / 1e5;
  return lines.map((line) => [
    share((line.left - page.left) / width(page)),
    share((line.top - page.top) / height(page)),
    share(width(line) / width(page)),
    share(height(line) / height(page)),
  ]);
}

export const isInBox = ([left, top, wide, high]: Box, x: number, y: number) =>
  x >= left && x <= left + wide && y >= top && y <= top + high;
