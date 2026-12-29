import type { PhrasingContent, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** A node of the editor's document, as ProseMirror writes it to JSON. */
export interface EditorNode {
  readonly type?: string | undefined;
  readonly attrs?: Readonly<Record<string, unknown>> | undefined;
  readonly content?: ReadonlyArray<EditorNode> | undefined;
  readonly marks?:
    | ReadonlyArray<{
        readonly type: string;
        readonly attrs?: Readonly<Record<string, unknown>> | undefined;
      }>
    | undefined;
  readonly text?: string | undefined;
}

/** How a block of the file writes emphasis and bullets, so an edit keeps the author's habit. */
interface Style {
  readonly em: "*" | "_";
  readonly bullet: "-" | "*" | "+";
}
interface Origin {
  readonly source: string;
  /** What the untouched block writes, to tell whether it was edited. Null for a source block. */
  readonly written: string;
  readonly style: Style;
  /** The text between the block before and this one. */
  readonly before: string;
}

/** A Markdown file open in the editor. Blocks the researcher does not touch keep their exact text. */
export interface PaperDocument {
  readonly nodes: ReadonlyArray<EditorNode>;
  readonly origins: ReadonlyArray<Origin>;
  readonly tail: string;
}

/** A block the editor cannot write back exactly, such as a table or an equation: edited as source. */
export const SOURCE_BLOCK = "paperSource";

const parser = unified().use(remarkParse).use(remarkGfm);
const PLAIN: Style = { em: "*", bullet: "-" };
const STYLES: ReadonlyArray<Style> = (["*", "_"] as const).flatMap((em) =>
  (["-", "*", "+"] as const).map((bullet) => ({ em, bullet })),
);
const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();

type Marks = NonNullable<EditorNode["marks"]>;

// What these two cannot hold is left out. The block then does not write back what it read, and
// `readPaperDocument` keeps it as source.
function inline(nodes: ReadonlyArray<PhrasingContent>, marks: Marks = []): EditorNode[] {
  return nodes.flatMap((node): EditorNode[] => {
    const text = (value: string, own: Marks = marks): EditorNode[] =>
      value === ""
        ? []
        : [{ type: "text", text: value, ...(own.length > 0 ? { marks: own } : {}) }];
    switch (node.type) {
      case "text":
        return text(node.value.replace(/\s*\n\s*/g, " "));
      case "inlineCode":
        // The editor lets code carry no other mark.
        return marks.length > 0 ? [] : text(node.value, [{ type: "code" }]);
      case "strong":
        return inline(node.children, [...marks, { type: "bold" }]);
      case "emphasis":
        return inline(node.children, [...marks, { type: "italic" }]);
      case "delete":
        return inline(node.children, [...marks, { type: "strike" }]);
      case "break":
        return [{ type: "hardBreak" }];
      case "link":
        return inline(node.children, [...marks, { type: "link", attrs: { href: node.url } }]);
      default:
        return [];
    }
  });
}

function block(node: RootContent): EditorNode {
  switch (node.type) {
    case "paragraph":
      return { type: "paragraph", content: inline(node.children) };
    case "heading":
      return { type: "heading", attrs: { level: node.depth }, content: inline(node.children) };
    case "thematicBreak":
      return { type: "horizontalRule" };
    case "blockquote":
      return { type: "blockquote", content: node.children.map(block) };
    case "list":
      return {
        type: node.ordered ? "orderedList" : "bulletList",
        ...(node.ordered ? { attrs: { start: node.start ?? 1 } } : {}),
        content: node.children.map((item) => ({
          type: "listItem",
          // The editor's list items start with a paragraph.
          content: item.children[0]?.type === "paragraph" ? item.children.map(block) : [],
        })),
      };
    default:
      return { type: SOURCE_BLOCK };
  }
}

const MARK_ORDER = ["link", "bold", "italic", "strike", "code"];

function writeInline(nodes: ReadonlyArray<EditorNode> = [], style: Style): string {
  const delimiter = (type: string) =>
    ({ bold: "**", italic: style.em, strike: "~~", code: "`" })[type] ?? "";
  let out = "";
  let open: Marks = [];
  const close = (count: number) => {
    // Markdown ignores a mark that ends in a space, so the space goes after it.
    const space = /\s*$/.exec(out)![0];
    out = out.slice(0, out.length - space.length);
    for (const mark of open.slice(open.length - count).reverse()) {
      out += mark.type === "link" ? `](${String(mark.attrs?.href ?? "")})` : delimiter(mark.type);
    }
    out += space;
    open = open.slice(0, open.length - count);
  };
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      close(open.length);
      out += "  \n";
      continue;
    }
    const text = node.text ?? "";
    const wanted = [...(node.marks ?? [])].sort(
      (left, right) => MARK_ORDER.indexOf(left.type) - MARK_ORDER.indexOf(right.type),
    );
    const link = wanted.find((mark) => mark.type === "link");
    // An address that is its own text needs no brackets.
    if (wanted.length === 1 && link !== undefined && link.attrs?.href === text) {
      close(open.length);
      out += text;
      continue;
    }
    let shared = 0;
    while (
      shared < open.length &&
      shared < wanted.length &&
      open[shared]!.type === wanted[shared]!.type &&
      open[shared]!.attrs?.href === wanted[shared]!.attrs?.href
    ) {
      shared++;
    }
    close(open.length - shared);
    const opening = wanted.slice(shared);
    const space = opening.length > 0 ? /^\s*/.exec(text)![0] : "";
    out +=
      space + opening.map((mark) => (mark.type === "link" ? "[" : delimiter(mark.type))).join("");
    out += text.slice(space.length);
    open = wanted;
  }
  close(open.length);
  return out;
}

const indent = (text: string, by: string) =>
  text
    .split("\n")
    .map((line, index) => (index === 0 || line === "" ? line : by + line))
    .join("\n");

function writeBlock(node: EditorNode, style: Style): string {
  const content = node.content ?? [];
  switch (node.type) {
    case SOURCE_BLOCK:
      return String(node.attrs?.source ?? "").replace(/\s+$/, "");
    case "heading":
      return `${"#".repeat(Number(node.attrs?.level ?? 1))} ${writeInline(content, style)}`;
    case "horizontalRule":
      return "---";
    case "blockquote":
      return content
        .map((child) => writeBlock(child, style))
        .join("\n\n")
        .split("\n")
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join("\n");
    case "bulletList":
    case "orderedList": {
      const start = Number(node.attrs?.start ?? 1);
      return content
        .map((item, index) => {
          const marker = node.type === "bulletList" ? style.bullet : `${start + index}.`;
          const inner = (item.content ?? [])
            .map((child) => writeBlock(child, style))
            .reduce((text, child, at) => {
              const nested = item.content![at]!.type !== "paragraph";
              return `${text}${nested ? "\n" : "\n\n"}${child}`;
            }, "")
            .trimStart();
          return `${marker} ${indent(inner, " ".repeat(marker.length + 1))}`;
        })
        .join("\n");
    }
    default:
      return writeInline(content, style);
  }
}

/** What stands under the title, such as the author and the date: its lines stay lines. */
function byline(node: RootContent): EditorNode {
  const read = block(node);
  if (node.type !== "paragraph") return read;
  const content = node.children.flatMap((child) =>
    child.type !== "text"
      ? inline([child])
      : child.value
          .split("\n")
          .flatMap((value, index): EditorNode[] => [
            ...(index === 0 ? [] : [{ type: "hardBreak" }]),
            ...(value.trim() === "" ? [] : [{ type: "text", text: value }]),
          ]),
  );
  return { ...read, content };
}

/** Opens a Markdown file for the editor. */
export function readPaperDocument(markdown: string): PaperDocument {
  const nodes: EditorNode[] = [];
  const origins: Origin[] = [];
  let end = 0;
  for (const child of parser.parse(markdown).children) {
    const from = child.position!.start.offset!;
    const to = child.position!.end.offset!;
    const source = markdown.slice(from, to);
    const before = markdown.slice(end, from);
    end = to;
    const origin = origins.length;
    let node: EditorNode | undefined;
    let style = PLAIN;
    // Equations look like plain text to the parser, and the editor would show them as such.
    if (!source.includes("$")) {
      const read =
        nodes.length === 1 && nodes[0]!.attrs?.level === 1 ? byline(child) : block(child);
      const exact = STYLES.find(
        (candidate) => squeeze(writeBlock(read, candidate)) === squeeze(source),
      );
      if (exact !== undefined) {
        node = read;
        style = exact;
      }
    }
    node ??= { type: SOURCE_BLOCK, attrs: { source } };
    nodes.push({ ...node, attrs: { ...node.attrs, origin } });
    origins.push({ source, before, style, written: writeBlock(node, style) });
  }
  return { nodes, origins, tail: markdown.slice(end) };
}

/** The file as edited. What was not edited is the same text, character by character. */
export function writePaperDocument(paper: PaperDocument, nodes: ReadonlyArray<EditorNode>): string {
  let last = -1;
  let out = "";
  nodes.forEach((node, index) => {
    const at = node.attrs?.origin;
    const origin = typeof at === "number" ? paper.origins[at] : undefined;
    const written = writeBlock(node, origin?.style ?? PLAIN);
    const text = origin !== undefined && written === origin.written ? origin.source : written;
    // An empty paragraph is where the cursor waits, not text.
    if (text === "") return;
    const follows = origin !== undefined && at === last + 1;
    out += follows ? origin.before : index === 0 || out === "" ? "" : "\n\n";
    out += text;
    last = typeof at === "number" ? at : Number.NaN;
  });
  if (out === "") return "";
  return out + (paper.origins.length === 0 ? "\n" : paper.tail);
}
