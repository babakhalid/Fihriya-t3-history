// The printed page of a paper, and the page numbers in its contents.
import { looks, type PaperLayout } from "@t3tools/shared/paperLayout";

const css = (text: string) =>
  `"${text.replaceAll(/["\\<$\n\r]/g, (found) => `\\${found.codePointAt(0)!.toString(16)} `)}"`;

/** The page pandoc fills in. It reads `$` itself, so text from the layout must bring none. */
export const printTemplate = (layout: PaperLayout, fontFaces: string) => {
  const look = looks(layout);
  const furniture = `font: 8pt ${css(look.font)}, "Carlito", "Helvetica Neue", Arial, sans-serif; color: #757575;`;
  return `<!doctype html>
<html lang="${layout.language ?? ""}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data: file:">
<title>$pagetitle$</title>
<style>
${fontFaces}
@page {
  size: A4;
  margin: 25mm 25mm 24mm;
  @top-right { content: ${css(look.header)}; ${furniture} }
  @bottom-center { content: ${look.pageNumbers ? "counter(page)" : '""'}; ${furniture} font-size: 9pt; color: #000; }
}
${look.cover ? "@page :first { @top-right { content: none } @bottom-center { content: none } }" : ""}
* { box-sizing: border-box; }
body { margin: 0; font: ${look.size}pt/${look.line} ${css(look.font)}, "Carlito", "Helvetica Neue", Arial, sans-serif; color: #000; text-align: ${look.justify ? "justify" : "start"}; overflow-wrap: break-word; }
p, ul, ol, blockquote, table, figure, pre { margin: 0 0 0.75em; }
p { orphans: 2; widows: 2; }
p:has(+ table), p:has(+ pre) { break-after: avoid; }
h1, h2, h3, h4, h5, h6 { text-align: start; break-after: avoid; line-height: 1.25; }
h1 { font-size: 1.55em; color: ${look.accent}; margin: ${look.chapterPages ? "0" : "1.4em"} 0 0.8em; ${look.chapterPages ? "break-before: page;" : ""} }
h2 { font-size: 1.23em; color: ${look.headings}; margin: 1.3em 0 0.6em; }
h3 { font-size: 1.05em; color: ${look.headings}; margin: 1.1em 0 0.5em; }
h4, h5, h6 { font-size: 1em; color: ${look.headings}; margin: 1em 0 0.4em; }
.Title { font-size: 1.73em; font-weight: 700; line-height: 1.3; color: ${look.accent}; text-align: center; }
.cover { break-after: page; text-align: center; color: ${look.headings}; font-size: 1.1em; line-height: 1.7; }
.cover > .CoverLogo + *, .cover > :first-child:not(.CoverLogo) { margin-top: 62mm; }
.CoverLogo img { max-width: 60mm; max-height: 25mm; }
.CoverLogo { margin-bottom: -30mm; }
.CoverLabel { color: #757575; }
.cover .Title { margin: 6mm 8mm 8mm; font-size: 1.58em; }
.contents { text-align: start; font-size: 0.9em; line-height: 1.5; }
.entry { display: flex; align-items: baseline; gap: 0.3em; }
.entry a { color: inherit; text-decoration: none; max-width: 90%; }
.entry .page { display: contents; }
.entry .page::before { content: ""; flex: 1; border-bottom: 1px dotted #555; min-width: 1em; }
.level1 { font-weight: 700; margin-top: 0.5em; }
.level2 { padding-left: 1.6em; }
ul, ol { padding-left: 1.9em; }
li { margin-bottom: 0.3em; }
li > p { margin-bottom: 0.3em; }
ul.task-list { list-style: none; }
blockquote { margin-left: 1em; padding-left: 0.9em; border-left: 2.5pt solid ${look.accent}; }
blockquote > :last-child { margin-bottom: 0; }
table { width: 100%; border-collapse: collapse; font-size: 0.86em; line-height: 1.3; text-align: start; margin-bottom: 1.2em; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { border: 0.5pt solid #bfbfbf; padding: 0.4em 0.5em; vertical-align: top; }
th { background: ${look.tableHead}; font-weight: 700; }
th:not([style]), td:not([style]) { text-align: start; }
figure { text-align: center; break-inside: avoid; }
figcaption { font-size: 0.86em; font-style: italic; color: #555; margin-top: 0.4em; }
img { max-width: 100%; max-height: 220mm; }
a { color: inherit; }
pre, code { font-family: Menlo, Consolas, monospace; font-size: 0.88em; }
pre { break-inside: avoid; white-space: pre-wrap; text-align: start; background: #f6f6f6; padding: 0.7em; }
hr { border: 0; border-top: 0.5pt solid #999; margin: 1.5em 0; }
.footnotes { font-size: 0.86em; }
</style>
</head>
<body>
$body$
</body>
</html>
`;
};

/** The page each contents entry is on, from the links inside a first print. */
export const headingPages = (pdf: Uint8Array): ReadonlyMap<string, number> => {
  // Chromium writes the page tree and the link targets uncompressed.
  const text = Buffer.from(pdf).toString("latin1");
  const kids = new Map<string, ReadonlyArray<string>>();
  for (const [, id, body] of text.matchAll(/(\d+) 0 obj\s*<<\/Type \/Pages(.*?)endobj/gs)) {
    const list = /\/Kids \[(.*?)\]/s.exec(body!)?.[1] ?? "";
    kids.set(
      id!,
      [...list.matchAll(/(\d+) 0 R/g)].map((found) => found[1]!),
    );
  }
  const children = new Set([...kids.values()].flat());
  const pagesOf = (id: string): ReadonlyArray<string> => kids.get(id)?.flatMap(pagesOf) ?? [id];
  const root = [...kids.keys()].find((id) => !children.has(id));
  const pages = root === undefined ? [] : pagesOf(root);
  const found = new Map<string, number>();
  for (const [, mark, page] of text.matchAll(/\/(fihriya-\d+) \[(\d+) 0 R/g)) {
    const index = pages.indexOf(page!);
    if (index >= 0) found.set(mark!, index + 1);
  }
  return found;
};

export const withPageNumbers = (html: string, pages: ReadonlyMap<string, number>) =>
  html.replaceAll(
    /(<span class="page" data-mark="(fihriya-\d+)">)(<\/span>)/g,
    (_, open: string, mark: string, close: string) => `${open}${pages.get(mark) ?? ""}${close}`,
  );
