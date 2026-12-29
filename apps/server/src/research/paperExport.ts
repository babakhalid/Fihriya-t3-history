// A paper as a Word or PDF file. Pandoc reads the Markdown; the app's own browser prints the PDF.
import { type ResearchExportFormat, ResearchError } from "@t3tools/contracts/research";
import { styleDocx } from "@t3tools/shared/paperDocx";
import { LAYOUT_FILE, looks, PaperLayout } from "@t3tools/shared/paperLayout";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as PreviewBrowser from "../preview/PreviewBrowser.ts";
import { sandboxDisabled } from "../preview/PreviewBrowserHost.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { EXPORT_FILTER } from "./exportFilter.ts";
import { headingPages, printTemplate, withPageNumbers } from "./exportLayout.ts";

const decodeLayout = Schema.decodeEffect(Schema.fromJsonString(PaperLayout));
const failWith = (message: string) =>
  Effect.mapError(
    (cause: { readonly message: string }) =>
      new ResearchError({ message: `${message} ${cause.message}` }),
  );

// Calibri comes with Word and not with macOS, where only Word can see it.
const WORD_FONTS = "/Applications/Microsoft Word.app/Contents/Resources/DFonts";
const CALIBRI = [
  ["Calibri.ttf", "400", "normal"],
  ["Calibrib.ttf", "700", "normal"],
  ["Calibrii.ttf", "400", "italic"],
  ["Calibriz.ttf", "700", "italic"],
] as const;

export const exportPaper = Effect.fn("exportPaper")(
  function* (input: {
    readonly cwd: string;
    readonly title: string;
    readonly contents: string;
    readonly format: ResearchExportFormat;
  }) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const process = yield* VcsProcess.VcsProcess;
    const { cwd, contents, format } = input;

    const layoutFile = path.join(cwd, LAYOUT_FILE);
    const layout = (yield* fileSystem.exists(layoutFile))
      ? yield* fileSystem.readFileString(layoutFile).pipe(Effect.flatMap(decodeLayout))
      : {};
    // Named from the manuscript's folder like every picture, or from the paper's.
    const logos = ["paper", "."].map((from) => path.resolve(cwd, from, layout.logo ?? ""));
    const logo =
      layout.logo === undefined
        ? undefined
        : yield* Effect.findFirst(logos, (file) => fileSystem.exists(file)).pipe(
            Effect.map(Option.getOrUndefined),
          );
    if (logo !== undefined && !logo.startsWith(`${path.resolve(cwd)}${path.sep}`)) {
      return yield* new ResearchError({
        message: `The logo in ${LAYOUT_FILE} must be in the paper's folder.`,
      });
    }

    const work = yield* fileSystem.makeTempDirectoryScoped({ prefix: "fihriya-export-" });
    const file = (name: string) => path.join(work, name);
    const fileUrl = (target: string) =>
      path.toFileUrl(target).pipe(Effect.map((url) => url.href.replaceAll("'", "%27")));
    yield* fileSystem.writeFileString(file("filter.lua"), EXPORT_FILTER);
    const settings = {
      cover: layout.cover,
      chapters: layout.chapterPages,
      contents: layout.contents,
      label: layout.coverLabel,
      logo,
    };
    const pandoc = (args: ReadonlyArray<string>) =>
      process.run({
        operation: "exportPaper.pandoc",
        // The installed app brings its own.
        command: globalThis.process.env.FIHRIYA_PANDOC ?? "pandoc",
        // Pictures are named from the manuscript's own folder.
        cwd: path.join(cwd, "paper"),
        args: [
          "--from=gfm-yaml_metadata_block",
          `--lua-filter=${file("filter.lua")}`,
          ...Object.entries(settings).flatMap(([name, value]) =>
            value === undefined ? [] : [`--metadata=${name}=${String(value)}`],
          ),
          ...args,
        ],
        stdin: contents,
        timeoutMs: 120_000,
        notFoundDetail:
          "Word and PDF files need pandoc. Install it from pandoc.org, then try again.",
      });

    if (format === "docx") {
      yield* pandoc(["--to=docx", `--output=${file("paper.docx")}`]);
      const plain = yield* fileSystem.readFile(file("paper.docx"));
      return yield* Effect.tryPromise({
        try: () =>
          styleDocx(plain, { ...looks(layout), title: input.title, language: layout.language }),
        catch: (cause) => new ResearchError({ message: String(cause) }),
      });
    }

    const browser = yield* (yield* PreviewBrowser.PreviewBrowser).executable;
    const faces =
      layout.font === "Calibri"
        ? yield* Effect.filter(CALIBRI, ([name]) =>
            fileSystem.exists(path.join(WORD_FONTS, name)),
          ).pipe(
            Effect.flatMap(
              Effect.forEach(([name, weight, style]) =>
                fileUrl(path.join(WORD_FONTS, name)).pipe(
                  Effect.map(
                    (url) =>
                      `@font-face { font-family: Calibri; font-weight: ${weight}; font-style: ${style}; src: url('${url}'); }`,
                  ),
                ),
              ),
            ),
          )
        : [];
    yield* fileSystem.writeFileString(file("page.html"), printTemplate(layout, faces.join("\n")));
    yield* pandoc([
      "--to=html5",
      "--standalone",
      "--embed-resources",
      "--mathml",
      `--template=${file("page.html")}`,
      `--metadata=pagetitle=${input.title}`,
      `--output=${file("paper.html")}`,
    ]);
    const address = yield* fileUrl(file("paper.html"));
    const print = process
      .run({
        operation: "exportPaper.print",
        command: browser,
        cwd: work,
        args: [
          "--headless",
          "--disable-gpu",
          ...(sandboxDisabled(globalThis.process.env) ? ["--no-sandbox"] : []),
          `--user-data-dir=${file("browser")}`,
          // The page is complete, and a paper must not call out to anyone when it is printed.
          "--host-resolver-rules=MAP * ~NOTFOUND",
          "--no-pdf-header-footer",
          `--print-to-pdf=${file("paper.pdf")}`,
          address,
        ],
        timeoutMs: 120_000,
      })
      .pipe(Effect.andThen(fileSystem.readFile(file("paper.pdf"))));
    const first = yield* print;
    if (layout.contents === undefined) return first;
    // Browsers cannot number a contents page, so the first print says where every heading went.
    const html = yield* fileSystem.readFileString(file("paper.html"));
    yield* fileSystem.writeFileString(
      file("paper.html"),
      withPageNumbers(html, headingPages(first)),
    );
    return yield* print;
  },
  Effect.scoped,
  failWith("Could not make the file."),
);
