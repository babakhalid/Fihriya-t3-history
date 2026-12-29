/** Gives a Word file from pandoc the look of the printed paper: styles, cover, header and page numbers. */
import JSZip from "jszip";

export interface DocxLook {
  readonly title: string;
  readonly language: string | undefined;
  readonly font: string;
  /** In points. */
  readonly size: number;
  readonly line: number;
  readonly justify: boolean;
  readonly accent: string;
  readonly headings: string;
  readonly tableHead: string;
  readonly header: string;
  readonly pageNumbers: boolean;
  readonly cover: boolean;
  readonly chapterPages: boolean;
}

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WORD_TYPES = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const xml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const hex = (colour: string) => colour.slice(1).toUpperCase();
/** Word counts letters in half points and distances in twentieths. */
const half = (points: number) => Math.round(points * 2);
const twips = (points: number) => Math.round(points * 20);

const styles = (look: DocxLook) => {
  const paragraph = (
    id: string,
    name: string,
    paragraphs: string,
    letters = "",
    basedOn = "Normal",
  ) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === "Normal" ? "" : `<w:basedOn w:val="${basedOn}"/>`}<w:qFormat/><w:pPr>${paragraphs}</w:pPr><w:rPr>${letters}</w:rPr></w:style>`;
  const spacing = (before: number, after: number, line = look.line) =>
    `<w:spacing w:before="${twips(before)}" w:after="${twips(after)}" w:line="${Math.round(line * 197)}" w:lineRule="auto"/>`;
  const letters = (scale: number, colour: string, more = "") =>
    `${more}<w:color w:val="${colour}"/><w:sz w:val="${half(look.size * scale)}"/><w:szCs w:val="${half(look.size * scale)}"/>`;
  const heading = (level: number, scale: number, colour: string, before: number, more = "") =>
    paragraph(
      `Heading${level}`,
      `heading ${level}`,
      `<w:keepNext/><w:keepLines/>${more}${spacing(before, look.size * 0.6, 1.25)}<w:jc w:val="left"/><w:outlineLvl w:val="${level - 1}"/>`,
      letters(scale, colour, "<w:b/><w:bCs/>"),
    );
  const [accent, below] = [hex(look.accent), hex(look.headings)];
  const body = look.justify ? '<w:jc w:val="both"/>' : "";
  const tabs = '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9070"/></w:tabs>';
  const line = (side: string) =>
    `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
  return new Map([
    ["BodyText", paragraph("BodyText", "Body Text", `${spacing(0, look.size * 0.75)}${body}`)],
    ["FirstParagraph", paragraph("FirstParagraph", "First Paragraph", "", "", "BodyText")],
    ["Compact", paragraph("Compact", "Compact", spacing(0, look.size * 0.25), "", "BodyText")],
    [
      "Title",
      paragraph(
        "Title",
        "Title",
        `${spacing(look.cover ? 6 : 0, look.size * 1.6, 1.3)}<w:jc w:val="center"/>`,
        letters(1.73, accent, "<w:b/><w:bCs/>"),
      ),
    ],
    [
      "Heading1",
      heading(
        1,
        1.55,
        accent,
        look.chapterPages ? 0 : 18,
        look.chapterPages ? "<w:pageBreakBefore/>" : "",
      ),
    ],
    ["Heading2", heading(2, 1.23, below, 14)],
    ["Heading3", heading(3, 1.05, below, 11)],
    ["Heading4", heading(4, 1, below, 10)],
    [
      "BlockText",
      paragraph(
        "BlockText",
        "Block Text",
        `<w:pBdr><w:left w:val="single" w:sz="20" w:space="8" w:color="${accent}"/></w:pBdr>${spacing(0, look.size * 0.75)}<w:ind w:left="454"/>`,
      ),
    ],
    [
      "Table",
      `<w:style w:type="table" w:default="1" w:styleId="Table"><w:name w:val="Table"/><w:pPr><w:spacing w:before="60" w:after="60" w:line="250" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr><w:rPr><w:sz w:val="${half(look.size * 0.86)}"/><w:szCs w:val="${half(look.size * 0.86)}"/></w:rPr><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(line).join("")}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:bCs/></w:rPr><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${hex(look.tableHead)}"/></w:tcPr></w:tblStylePr></w:style>`,
    ],
    // Its own size and alignment, since a paragraph's style wins over its table's.
    [
      "TableText",
      paragraph(
        "TableText",
        "Table Text",
        '<w:spacing w:before="60" w:after="60" w:line="250" w:lineRule="auto"/>',
        letters(0.86, "000000"),
      ),
    ],
    ...["ImageCaption", "TableCaption"].map((id): [string, string] => [
      id,
      paragraph(
        id,
        id === "ImageCaption" ? "Image Caption" : "Table Caption",
        `${spacing(4, look.size)}<w:jc w:val="center"/>`,
        letters(0.86, "555555", "<w:i/><w:iCs/>"),
      ),
    ]),
    [
      "CaptionedFigure",
      paragraph("CaptionedFigure", "Captioned Figure", '<w:keepNext/><w:jc w:val="center"/>'),
    ],
    [
      "CoverLogo",
      paragraph(
        "CoverLogo",
        "Cover Logo",
        '<w:spacing w:before="700" w:after="0"/><w:jc w:val="center"/>',
      ),
    ],
    [
      "CoverLabel",
      paragraph(
        "CoverLabel",
        "Cover Label",
        `<w:spacing w:before="2600" w:after="200"/><w:jc w:val="center"/>`,
        letters(1.1, "757575"),
      ),
    ],
    [
      "CoverText",
      paragraph(
        "CoverText",
        "Cover Text",
        `${spacing(0, look.size, 1.7)}<w:jc w:val="center"/>`,
        letters(1.1, below),
      ),
    ],
    [
      "TOC1",
      paragraph(
        "TOC1",
        "toc 1",
        `${tabs}${spacing(5, 0, 1.3)}`,
        letters(0.9, "000000", "<w:b/><w:bCs/>"),
      ),
    ],
    [
      "TOC2",
      paragraph(
        "TOC2",
        "toc 2",
        `${tabs}${spacing(0, 0, 1.3)}<w:ind w:left="284"/>`,
        letters(0.9, "000000"),
      ),
    ],
    [
      "Header",
      paragraph("Header", "header", '<w:jc w:val="right"/>', letters(8 / look.size, "757575")),
    ],
    [
      "Footer",
      paragraph("Footer", "footer", '<w:jc w:val="center"/>', letters(9 / look.size, "000000")),
    ],
    [
      "Hyperlink",
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr/></w:style>',
    ],
  ]);
};

const restyle = (source: string, look: DocxLook) => {
  const own = styles(look);
  const kept = source.replaceAll(/<w:style\b.*?<\/w:style>/gs, (style) =>
    own.has(/w:styleId="([^"]+)"/.exec(style)?.[1] ?? "") ? "" : style,
  );
  const font = xml(look.font);
  const defaults = `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="${half(look.size)}"/><w:szCs w:val="${half(look.size)}"/>${look.language ? `<w:lang w:val="${xml(look.language)}"/>` : ""}</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults>`;
  return kept
    .replace(/<w:docDefaults>.*?<\/w:docDefaults>/s, defaults)
    .replace("</w:styles>", `${[...own.values()].join("")}</w:styles>`);
};

const page = (source: string, look: DocxLook) => {
  const section = `<w:headerReference w:type="default" r:id="fihriyaHeader"/><w:footerReference w:type="default" r:id="fihriyaFooter"/>`;
  // A4 with the printed page's margins.
  const size =
    '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1361" w:left="1418" w:header="680" w:footer="680" w:gutter="0"/>';
  return (
    source
      .replace(/<w:tbl>.*?<\/w:tbl>/gs, (table) =>
        table.replaceAll('<w:pStyle w:val="Compact" />', '<w:pStyle w:val="TableText" />'),
      )
      // The caption above a table or a figure stays with it.
      .replaceAll(
        /<w:p>(?:<w:pPr>((?:(?!<\/w:pPr>).)*)<\/w:pPr>)?((?:(?!<\/?w:p>).)*<\/w:p>\s*(?:<w:tbl>|<w:p>\s*<w:pPr>\s*<w:pStyle w:val="SourceCode"))/gs,
        (_, style: string | undefined, rest: string) =>
          `<w:p><w:pPr>${/<w:pStyle[^>]*>/.exec(style ?? "")?.[0] ?? ""}<w:keepNext/>${(style ?? "").replace(/<w:pStyle[^>]*>/, "")}</w:pPr>${rest}`,
      )
      .replace(
        /<w:sectPr\s*\/>|<w:sectPr>(.*?)<\/w:sectPr>(?!.*<w:sectPr)/s,
        (_, inner: string | undefined) =>
          `<w:sectPr>${section}${inner ?? ""}${size}${look.cover ? "<w:titlePg/>" : ""}</w:sectPr>`,
      )
      .replace(/<w:document\b(?![^>]*xmlns:r=)/, `<w:document xmlns:r="${RELATIONS}"`)
  );
};

export async function styleDocx(docx: Uint8Array, look: DocxLook): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(docx);
  const edit = async (name: string, change: (text: string) => string) => {
    const file = zip.file(name);
    if (file === null) throw new Error(`The Word file has no ${name}.`);
    zip.file(name, change(await file.async("string")));
  };
  await edit("word/styles.xml", (text) => restyle(text, look));
  await edit("word/document.xml", (text) => page(text, look));
  await edit("word/_rels/document.xml.rels", (text) =>
    text.replace(
      "</Relationships>",
      `<Relationship Id="fihriyaHeader" Type="${RELATIONS}/header" Target="header1.xml"/><Relationship Id="fihriyaFooter" Type="${RELATIONS}/footer" Target="footer1.xml"/></Relationships>`,
    ),
  );
  await edit("[Content_Types].xml", (text) =>
    text.replace(
      "</Types>",
      `<Override PartName="/word/header1.xml" ContentType="${WORD_TYPES}.header+xml"/><Override PartName="/word/footer1.xml" ContentType="${WORD_TYPES}.footer+xml"/></Types>`,
    ),
  );
  await edit("docProps/core.xml", (text) =>
    text
      .replace(/<dc:title>.*?<\/dc:title>|<dc:title\s*\/>/s, "")
      .replace(
        "</cp:coreProperties>",
        `<dc:title>${xml(look.title)}</dc:title></cp:coreProperties>`,
      ),
  );
  zip.file(
    "word/header1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${NS}><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:t xml:space="preserve">${xml(look.header)}</w:t></w:r></w:p></w:hdr>`,
  );
  zip.file(
    "word/footer1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>${look.pageNumbers ? '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>' : ""}</w:p></w:ftr>`,
  );
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
