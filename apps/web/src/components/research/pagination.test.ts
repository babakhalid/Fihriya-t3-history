import { expect, it } from "vite-plus/test";

import { paginate, type Piece } from "./pagination";

/** Pieces under each other, by height; `text` has lines of ten. */
const column = (
  ...parts: ReadonlyArray<
    readonly [
      height: number,
      options?: Partial<Pick<Piece, "opens" | "leads">> & { text?: boolean },
    ]
  >
) => {
  let top = 0;
  return parts.map(([height, { text = false, opens = false, leads = false } = {}]): Piece => {
    const piece = {
      top,
      bottom: top + height,
      opens,
      leads,
      split: text
        ? (limit: number) => {
            const line = piece.top + Math.floor((limit - piece.top) / 10) * 10;
            return line - piece.top < 20 ? null : { at: line, top: line };
          }
        : null,
    };
    top += height;
    return piece;
  });
};

it("divides text over pages the way a word processor does", () => {
  // Lines of a paragraph go on to the next page, over as many as it takes.
  expect(paginate(column([60], [250, { text: true }]), 100)).toEqual([
    { piece: 1, at: 100 },
    { piece: 1, at: 200 },
    { piece: 1, at: 300 },
  ]);
  // A table that does not fit moves as a whole, with the heading and the caption above it.
  expect(paginate(column([60], [10, { leads: true }], [10, { leads: true }], [50]), 100)).toEqual([
    { piece: 1, at: null },
  ]);
  // A chapter opens a page, but not a second one when it is there already.
  expect(paginate(column([30], [20, { opens: true }], [20, { opens: true }]), 100)).toEqual([
    { piece: 1, at: null },
    { piece: 2, at: null },
  ]);
  expect(paginate(column([20, { opens: true }]), 100)).toEqual([]);
  // What is taller than a page and cannot be divided does not go on forever.
  expect(paginate(column([300], [20]), 100)).toEqual([{ piece: 1, at: null }]);
});
