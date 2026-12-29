/** How a paper looks: on the page it is written on, in Word and in print. */
import * as Schema from "effect/Schema";

export const LAYOUT_FILE = "paper/layout.json";

const Colour = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/));
const Line = Schema.String.check(Schema.isMaxLength(300));

/** What `paper/layout.json` may say. All of it is optional. */
export const PaperLayout = Schema.Struct({
  /** For the spelling check and screen readers, such as `fr`. */
  language: Schema.optional(
    Schema.String.check(Schema.isPattern(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]+)*$/)),
  ),
  font: Schema.optional(Schema.String.check(Schema.isPattern(/^[\p{L}\p{N} _-]{1,60}$/u))),
  /** In points. */
  fontSize: Schema.optional(
    Schema.Number.check(Schema.isGreaterThanOrEqualTo(8), Schema.isLessThanOrEqualTo(16)),
  ),
  lineHeight: Schema.optional(
    Schema.Number.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(2.5)),
  ),
  justify: Schema.optional(Schema.Boolean),
  /** The title, the chapters and the bar beside a quotation. */
  accent: Schema.optional(Colour),
  /** The sections below a chapter, and the lines on the cover. */
  headings: Schema.optional(Colour),
  tableHead: Schema.optional(Colour),
  /** Printed at the top of every page but the cover. */
  header: Schema.optional(Line),
  pageNumbers: Schema.optional(Schema.Boolean),
  /** A page of its own for the title and the lines under it. */
  cover: Schema.optional(Schema.Boolean),
  coverLabel: Schema.optional(Line),
  /** A picture, named from the manuscript's folder like every other. */
  logo: Schema.optional(Line),
  /** The heading whose section becomes a contents page. */
  contents: Schema.optional(Line),
  /** Every chapter starts on a new page. */
  chapterPages: Schema.optional(Schema.Boolean),
});
/** The same in words, for the agents. */
export const LAYOUT_FIELDS =
  "`language` (such as `fr`), `font`, `fontSize` and `lineHeight`, `justify`, the colours `accent` (title and chapters), `headings` (sections) and `tableHead` as `#RRGGBB`, `header` (the line on top of every page), `pageNumbers`, `cover` (true for a title page with the lines under the title), `coverLabel`, `logo` (a picture's path, such as `figures/logo.png`), `contents` (the heading whose section becomes a contents page with page numbers) and `chapterPages` (true to start chapters on a new page)";

export type PaperLayout = typeof PaperLayout.Type;

export const looks = (layout: PaperLayout) => ({
  font: layout.font ?? "Times New Roman",
  size: layout.fontSize ?? 11,
  line: layout.lineHeight ?? 1.35,
  justify: layout.justify ?? true,
  accent: layout.accent ?? "#000000",
  headings: layout.headings ?? "#000000",
  tableHead: layout.tableHead ?? "#F2F2F2",
  header: layout.header ?? "",
  pageNumbers: layout.pageNumbers ?? true,
  cover: layout.cover ?? false,
  chapterPages: layout.chapterPages ?? false,
});
