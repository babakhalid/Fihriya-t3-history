import { describe, expect, it } from "vite-plus/test";

import { isInBox, selectionBoxes } from "./remarkBoxes";

const rect = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

describe("selectionBoxes", () => {
  const page = rect(100, 100, 300, 500);

  it("joins the runs of a line and keeps lines and columns apart", () => {
    expect(
      selectionBoxes(
        [
          rect(120, 140, 160, 150),
          rect(162, 141, 200, 151),
          rect(120, 160, 180, 170),
          rect(260, 160, 290, 170),
        ],
        page,
      ),
    ).toEqual([
      [0.1, 0.1, 0.4, 0.0275],
      [0.1, 0.15, 0.3, 0.025],
      [0.8, 0.15, 0.15, 0.025],
    ]);
  });

  it("leaves out what is on another page or empty", () => {
    expect(selectionBoxes([rect(120, 600, 160, 610), rect(120, 140, 120, 150)], page)).toEqual([]);
  });

  it("finds the box under a click", () => {
    expect(isInBox([0.1, 0.1, 0.4, 0.05], 0.2, 0.12)).toBe(true);
    expect(isInBox([0.1, 0.1, 0.4, 0.05], 0.6, 0.12)).toBe(false);
  });
});
