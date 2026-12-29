import { describe, expect, it } from "vite-plus/test";

import {
  type EditorNode,
  readPaperDocument,
  SOURCE_BLOCK,
  writePaperDocument,
} from "./paperDocument.ts";

const PAPER = `---
title: A paper
---

# Agents *that* improve

We found **eleven** studies [@smith2020],
wrapped over two lines. See https://example.org and [the plan](protocol.md).

Setext heading
==============

The rate is $r_1 * r_2$ per task, and 5 \\* 3 stays.

$$
x_1 = \\frac{a}{b}
$$

| Study | N |
|-------|--:|
| A     | 3 |

* one
* two with \`code\`
  * nested

3. third
4. fourth

> A quote
> on two lines.

\`\`\`ts
const x = 1;
\`\`\`

- [ ] a task

<!-- a comment -->

A footnote.[^1]

[^1]: Its text.


Two blank lines above, and __strong__ the other way.
`;

const edit = (markdown: string, change: (nodes: EditorNode[]) => void) => {
  const paper = readPaperDocument(markdown);
  const nodes = structuredClone(paper.nodes) as EditorNode[];
  change(nodes);
  return writePaperDocument(paper, nodes);
};
const text = (value: string): EditorNode => ({ type: "text", text: value });

describe("the paper in the editor", () => {
  it("writes an untouched file back exactly", () => {
    expect(edit(PAPER, () => {})).toBe(PAPER);
    expect(edit("", () => {})).toBe("");
    expect(edit("No newline at the end", () => {})).toBe("No newline at the end");
  });

  it("changes only the block that was edited", () => {
    const written = edit(PAPER, (nodes) => {
      const at = nodes.findIndex((node) => node.type === "bulletList");
      const list = nodes[at]!;
      nodes[at] = {
        ...list,
        content: [
          ...list.content!,
          { type: "listItem", content: [{ type: "paragraph", content: [text("three")] }] },
        ],
      };
    });
    expect(written).toBe(PAPER.replace("  * nested\n", "  * nested\n* three\n"));
  });

  it("keeps equations, tables and notes as source instead of guessing", () => {
    const { nodes, origins } = readPaperDocument(PAPER);
    const source = nodes
      .filter((node) => node.type === SOURCE_BLOCK)
      .map((node) => String(node.attrs?.source).split("\n")[0]);
    expect(source).toContain("| Study | N |");
    expect(source).toContain("$$");
    expect(source).toContain("The rate is $r_1 * r_2$ per task, and 5 \\* 3 stays.");
    expect(source).toContain("[^1]: Its text.");
    expect(origins.some(({ source: block }) => block.startsWith("We found"))).toBe(true);
    expect(nodes.find((node) => node.type === "paragraph")?.content?.[0]?.text).toBe("We found ");
  });

  it("adds, removes and reorders blocks", () => {
    const base = "One.\n\nTwo.\n\nThree.\n";
    const added = { type: "paragraph", content: [text("New.")] };
    expect(edit(base, (nodes) => nodes.splice(1, 0, added))).toBe(
      "One.\n\nNew.\n\nTwo.\n\nThree.\n",
    );
    expect(edit(base, (nodes) => nodes.splice(1, 1))).toBe("One.\n\nThree.\n");
    expect(edit(base, (nodes) => nodes.reverse())).toBe("Three.\n\nTwo.\n\nOne.\n");
    expect(edit("", (nodes) => nodes.push(added))).toBe("New.\n");
  });

  it("puts spaces outside the marks and nests them", () => {
    const written = edit("x\n", (nodes) => {
      nodes[0] = {
        type: "paragraph",
        content: [
          text("A "),
          { ...text("bold "), marks: [{ type: "bold" }] },
          { ...text("both"), marks: [{ type: "italic" }, { type: "bold" }] },
          text(" end"),
        ],
      };
    });
    expect(written).toBe("A **bold *both*** end\n");
  });
});

it("keeps the lines under the title apart, and the file as it was", () => {
  const text = "# Title\n\nBy Ada Author\nDecember 2026\n\nOne\nparagraph.\n";
  const paper = readPaperDocument(text);
  expect(paper.nodes[1]?.content?.map(({ type }) => type)).toEqual(["text", "hardBreak", "text"]);
  expect(paper.nodes[2]?.content).toEqual([{ type: "text", text: "One paragraph." }]);
  expect(writePaperDocument(paper, paper.nodes)).toBe(text);
});
