import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { extractedTextPath } from "../attachmentPaths.ts";
import { createAttachmentId, createPendingAttachmentId } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import { starterFiles } from "./paperFiles.ts";
import { fileNames, fileUploads, findUploads } from "./paperUploads.ts";

it("names stay in their folder and never replace each other", () => {
  assert.deepStrictEqual(
    fileNames(["a.pdf", "A.pdf", "../../.ssh/config", "C:\\x|y.pdf", "...", "e\u0301.pdf"]),
    ["a.pdf", "A (2).pdf", "ssh-config", "C--x-y.pdf", "file", "é.pdf"],
  );
  const [long] = fileNames([`${"é".repeat(250)}.docx`]);
  assert.isBelow(Buffer.byteLength(long!), 240);
  assert.isTrue(long!.endsWith(".docx"));
});

it("a review starts from the researcher's files, and lists their references", () => {
  const model = { instanceId: ProviderInstanceId.make("one"), model: "one" };
  const files = new Map(
    starterFiles(
      {
        version: 1,
        title: "T",
        question: "Q",
        team: { author: model, reviewer: model, librarian: model },
        underReview: ["library/files/mine.pdf"],
      },
      ["library/files/ref.pdf"],
    ),
  );
  assert.include(files.get("AGENTS.md"), "- `library/files/mine.pdf`");
  assert.include(files.get("paper/paper.md"), "library/files/mine.pdf");
  assert.include(
    files.get("library/sources.md"),
    "|  | ref.pdf |  | Added by the researcher | `files/ref.pdf` |",
  );
  assert.notInclude(files.get("library/sources.md"), "mine.pdf");
});

it.live("uploads move into the paper, a Word file with its text", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { attachmentsDir } = yield* ServerConfig.ServerConfig;
    const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "fihriya-uploads-" });
    yield* fileSystem.makeDirectory(attachmentsDir, { recursive: true });
    const store = Effect.fnUntraced(function* (attachmentId: string, extension: string) {
      const file = path.join(attachmentsDir, `${attachmentId}.${extension}`);
      yield* fileSystem.writeFileString(file, extension);
      return file;
    });
    const [word, pdf] = [createPendingAttachmentId(".docx"), createPendingAttachmentId(".pdf")];
    const stored = yield* store(word, "docx");
    yield* store(pdf, "pdf");
    yield* fileSystem.writeFileString(extractedTextPath(stored), "its words");

    const uploads = yield* findUploads([
      { attachmentId: word, name: "Mine.docx" },
      { attachmentId: pdf, name: "Ref.pdf" },
    ]);
    yield* fileUploads(cwd, uploads);
    const files = path.join(cwd, "library/files");
    assert.deepStrictEqual((yield* fileSystem.readDirectory(files)).toSorted(), [
      "Mine.docx",
      "Mine.docx.txt",
      "Ref.pdf",
    ]);
    assert.strictEqual(
      yield* fileSystem.readFileString(path.join(files, "Mine.docx.txt")),
      "its words",
    );
    assert.deepStrictEqual(yield* fileSystem.readDirectory(attachmentsDir), []);

    const gone = yield* findUploads([{ attachmentId: pdf, name: "Ref.pdf" }]).pipe(Effect.flip);
    assert.include(gone.message, "Ref.pdf");
    // A file that belongs to a chat is not an upload for a paper.
    const other = createAttachmentId("thread-1", ".pdf")!;
    yield* store(other, "pdf");
    yield* findUploads([{ attachmentId: other, name: "x.pdf" }]).pipe(Effect.flip);
  }).pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "fihriya-config-" }).pipe(
        Layer.provideMerge(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
    Effect.scoped,
  ),
);
