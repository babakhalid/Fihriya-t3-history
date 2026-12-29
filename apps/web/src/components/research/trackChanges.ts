import { readPaperDocument } from "@fihriya/client-runtime/paper-document";
import type { ResearchVersion } from "@fihriya/contracts/research";
import { diffArrays } from "diff";

/** A stretch of the paper: as it was, new, gone, or with changed words marked inside. */
export interface TrackedBlock {
  readonly id: number;
  readonly kind: "same" | "added" | "removed" | "changed";
  /** Changed words are in `<ins>` and `<del>`. */
  readonly markdown: string;
}

// What Markdown would break when it is marked in part: equations, code, links, tags and emphasis.
const TOKEN =
  /\$\$[^$]+\$\$|\$[^$\n]+\$|`[^`]+`|!?\[[^\]]*\]\([^)]*\)|\[\^[^\]]+\]|<[^>]+>|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\\.|\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu;
const tokens = (text: string) => text.match(TOKEN) ?? [];
const mark = (tag: "ins" | "del", text: string) => {
  const inner = text.trim();
  return inner === "" ? "" : text.replace(inner, () => `<${tag}>${inner}</${tag}>`);
};

/** One line of text with its changed words marked. */
function trackWords(before: string, after: string): string {
  let out = "";
  let [gone, come] = ["", ""];
  const flush = () => {
    out += `${mark("del", gone)}${mark("ins", come) || (gone === "" ? come : "")}`;
    [gone, come] = ["", ""];
  };
  const parts = diffArrays(tokens(before), tokens(after));
  parts.forEach((part, index) => {
    const text = part.value.join("");
    if (part.removed) gone += text;
    else if (part.added) come += text;
    // A space between two changed words belongs to one change, not to three.
    else if (text.trim() === "" && gone !== "" && come !== "" && index < parts.length - 1) {
      gone += text;
      come += text;
    } else {
      flush();
      out += text;
    }
  });
  flush();
  return out;
}

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** How many words two texts share, from 0 to 1. */
function likeness(before: string, after: string) {
  const [a, b] = [words(before), words(after)];
  if (a.size + b.size === 0) return before.trim() === after.trim() ? 1 : 0;
  return (2 * [...a].filter((word) => b.has(word)).length) / (a.size + b.size);
}

interface Pair {
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}
/** Puts every old piece beside the new one it became, and leaves the rest alone, in reading order. */
function align(
  before: ReadonlyArray<string>,
  after: ReadonlyArray<string>,
  alike: (before: string, after: string) => boolean,
): ReadonlyArray<Pair> {
  const pairs: Pair[] = [];
  let gone: string[] = [];
  const settle = (come: ReadonlyArray<string>) => {
    for (const piece of come) {
      const at = gone.findIndex((old) => alike(old, piece));
      if (at >= 0) {
        pairs.push(...gone.slice(0, at).map((old) => ({ before: old })));
        pairs.push({ before: gone[at], after: piece });
        gone = gone.slice(at + 1);
      } else pairs.push({ after: piece });
    }
    pairs.push(...gone.map((old) => ({ before: old })));
    gone = [];
  };
  for (const part of diffArrays([...before], [...after])) {
    if (part.removed) gone = part.value;
    else if (part.added) settle(part.value);
    else {
      settle([]);
      pairs.push(...part.value.map((same) => ({ before: same, after: same })));
    }
  }
  settle([]);
  return pairs;
}

const kindOf = (block: string) =>
  /^(?: {4}|\t|\s*(?:```|~~~|\$\$|<|!\[))/.test(block)
    ? "whole"
    : /^\s*\|/.test(block)
      ? "table"
      : /^\s*(?:[-*+]|\d+[.)])\s/.test(block)
        ? "list"
        : /^#/.test(block)
          ? "heading"
          : /^\s*>/.test(block)
            ? "quote"
            : "text";

/** A picture alone has a caption, so it stays a piece of its own. */
const isPicture = (block: string) => /^\s*!\[/.test(block);

// What a line starts with to be a heading, an item or a quotation.
const LEAD = /^\s*(?:#{1,6}\s+|(?:>\s?)*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?)/;
const trackLine = (before: string | undefined, after: string | undefined) => {
  const lead = LEAD.exec(after ?? before ?? "")![0];
  const text = (line: string | undefined) => line?.replace(LEAD, "") ?? "";
  return `${lead}${trackWords(text(before), text(after))}`;
};

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

function trackTable(before: string, after: string): string {
  const rows = (table: string) => table.trim().split("\n");
  const [head = "", rule = "", ...body] = rows(after);
  const [oldHead = "", , ...oldBody] = rows(before);
  const row = ({ before: old, after: now }: Pair) => {
    const [was, is] = [old === undefined ? [] : cells(old), now === undefined ? [] : cells(now)];
    return `| ${(now === undefined ? was : is)
      .map((_, column) => trackWords(was[column] ?? "", is[column] ?? "") || " ")
      .join(" | ")} |`;
  };
  return [
    row({ before: oldHead, after: head }),
    rule,
    ...align(oldBody, body, (a, b) => cells(a)[0] === cells(b)[0] || likeness(a, b) > 0.5).map(row),
  ].join("\n");
}

function trackBlock(before: string, after: string): string {
  const kind = kindOf(after);
  if (kind === "table") return trackTable(before, after);
  if (kind === "list") {
    return align(before.split("\n"), after.split("\n"), (a, b) => likeness(a, b) > 0.4)
      .map((pair) => trackLine(pair.before, pair.after))
      .join("\n");
  }
  return trackLine(before, after);
}

// Where a line of a paragraph ends in the file says nothing about the text.
const blocksOf = (markdown: string) =>
  readPaperDocument(markdown).origins.map(({ source }) =>
    ["text", "quote"].includes(kindOf(source)) && !/(?: {2}|\\)\n/.test(source)
      ? source.replaceAll(/\n(?:\s*>\s?)?/g, " ")
      : source.trimEnd(),
  );

const columns = (table: string) => cells(table.trim().split("\n")[0]!).length;
const comparable = (before: string, after: string) => {
  const kind = kindOf(after);
  return (
    kind !== "whole" &&
    kind === kindOf(before) &&
    (kind !== "table" || columns(before) === columns(after)) &&
    likeness(before, after) > (kind === "table" || kind === "list" ? 0.3 : 0.4)
  );
};

/** The whole paper with what changed between two versions marked in place. */
export function trackChanges(before: string, after: string): ReadonlyArray<TrackedBlock> {
  const blocks: Array<Omit<TrackedBlock, "id">> = [];
  for (const pair of align(blocksOf(before), blocksOf(after), comparable)) {
    const kind =
      pair.before === undefined
        ? "added"
        : pair.after === undefined
          ? "removed"
          : pair.before === pair.after
            ? "same"
            : "changed";
    const markdown =
      kind === "changed" ? trackBlock(pair.before!, pair.after!) : (pair.after ?? pair.before!);
    const last = blocks.at(-1);
    // Text that did not change is shown in one piece, which keeps a long paper quick.
    if (kind === "same" && last?.kind === "same" && ![last.markdown, markdown].some(isPicture)) {
      blocks[blocks.length - 1] = { kind, markdown: `${last.markdown}\n\n${markdown}` };
    } else blocks.push({ kind, markdown });
  }
  return blocks.map((block, id) => ({ id, ...block }));
}

/** A round of the paper's history, or what came before the first. */
export interface PaperRound {
  /** Such as `R003`, or null before the first round. */
  readonly name: string | null;
  /** The versions of the manuscript in it, newest first. */
  readonly versions: ReadonlyArray<ResearchVersion>;
  /** The last version before it, which its changes are counted from. */
  readonly base: string | null;
}

/** Groups the manuscript's versions, newest first, by round. An edit in between belongs to the round before it. */
export function roundsOfPaper(history: ReadonlyArray<ResearchVersion>): ReadonlyArray<PaperRound> {
  const rounds: Array<{ name: string | null; versions: ResearchVersion[]; base: string | null }> =
    [];
  let name: string | null = null;
  for (const version of history.toReversed()) {
    name = /^(R\d+): /.exec(version.subject)?.[1] ?? name;
    const current = rounds.at(-1);
    if (current?.name === name) {
      if (version.manuscript) current.versions.unshift(version);
    } else if (version.manuscript) {
      rounds.push({ name, versions: [version], base: current?.versions[0]?.commit ?? null });
    }
  }
  return rounds.toReversed();
}
