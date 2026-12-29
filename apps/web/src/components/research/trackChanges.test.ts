import { describe, expect, it } from "vite-plus/test";

import { roundsOfPaper, trackChanges } from "./trackChanges";

const marked = (before: string, after: string) =>
  trackChanges(before, after).map(({ kind, markdown }) => [kind, markdown]);

describe("trackChanges", () => {
  it("marks changed words in place and keeps what is around them", () => {
    expect(
      marked(
        "# Title\n\nWe found **twelve** studies in the\nlibrary.\n\nGone for good.",
        "# Title\n\nWe found **eleven** studies in the library.\n\nQuite another subject here.",
      ),
    ).toEqual([
      ["same", "# Title"],
      ["changed", "We found <del>**twelve**</del><ins>**eleven**</ins> studies in the library."],
      ["added", "Quite another subject here."],
      ["removed", "Gone for good."],
    ]);
  });

  it("does not take a new line break in the file for a change", () => {
    expect(marked("One long\nparagraph.", "One\nlong paragraph.")).toEqual([
      ["same", "One long paragraph."],
    ]);
  });

  it("marks cells of a table and items of a list, so that both stay what they are", () => {
    expect(
      marked(
        "| A | B |\n|---|--:|\n| one | 1 |\n| two | 2 |",
        "| A | B |\n|---|--:|\n| one | 3 |\n| four | 4 |",
      ),
    ).toEqual([
      [
        "changed",
        "| A | B |\n|---|--:|\n| one | <del>1</del><ins>3</ins> |\n| <ins>four</ins> | <ins>4</ins> |\n| <del>two</del> | <del>2</del> |",
      ],
    ]);
    expect(marked("- keep this\n- drop", "- keep this one\n- new")).toEqual([
      ["changed", "- keep this <ins>one</ins>\n- <ins>new</ins>\n- <del>drop</del>"],
    ]);
  });

  it("shows a changed equation, picture or code as a whole", () => {
    expect(marked("$$\nx = 1\n$$", "$$\nx = 2\n$$")).toEqual([
      ["added", "$$\nx = 2\n$$"],
      ["removed", "$$\nx = 1\n$$"],
    ]);
  });
});

it("groups the versions by round, each counted from the last version before it", () => {
  const version = (commit: string, subject: string, manuscript = true) => ({
    commit,
    subject,
    manuscript,
    at: "",
  });
  const rounds = roundsOfPaper([
    version("e", "R002: Wrote more"),
    version("d", "The researcher edited paper/paper.md"),
    version("c", "R001: Revise", false),
    version("b", "R001: Wrote"),
    version("a", "Start the paper"),
  ]);
  expect(
    rounds.map(({ name, base, versions }) => [name, base, versions.map((v) => v.commit)]),
  ).toEqual([
    ["R002", "d", ["e"]],
    ["R001", "a", ["d", "b"]],
    [null, null, ["a"]],
  ]);
});
