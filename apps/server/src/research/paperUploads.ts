// The files a researcher gives when a paper starts: from Fihriya's upload store into `library/files/`.
import { ResearchError, type ResearchUpload } from "@fihriya/contracts/research";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  parseThreadSegmentFromAttachmentId,
  PENDING_ATTACHMENT_THREAD_SEGMENT,
  removeAttachmentFiles,
  resolveAttachmentPathById,
} from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import * as DocumentText from "../provider/DocumentText.ts";

export const SOURCE_FILES = "library/files";

/** Names that stay inside one folder, differ from each other, and fit in a Markdown table. */
export const fileNames = (names: ReadonlyArray<string>): ReadonlyArray<string> => {
  const taken = new Set<string>();
  return names.map((given) => {
    const clean = given
      .normalize("NFC")
      .replaceAll(/[\u0000-\u001f\u007f/\\|`<>:"?*]/g, "-")
      .replace(/^[.\s-]+/, "")
      .trim();
    const [, stem = "", extension = ""] = /^(.*?)(\.[^.\s]{1,10})?$/.exec(clean) ?? [];
    let short = stem || "file";
    // File systems count bytes, up to 255.
    while (Buffer.byteLength(short) > 200) short = short.replace(/.$/u, "");
    let name = `${short}${extension}`;
    // Upper and lower case are the same file on macOS and Windows.
    for (let copy = 2; taken.has(name.toLowerCase()); copy++)
      name = `${short} (${copy})${extension}`;
    taken.add(name.toLowerCase());
    return name;
  });
};

/** Where each upload waits. Fails for one that is gone, so that no paper starts without it. */
export const findUploads = Effect.fn("paperUploads.find")(function* (
  uploads: ReadonlyArray<ResearchUpload>,
) {
  const { attachmentsDir } = yield* ServerConfig.ServerConfig;
  const names = fileNames(uploads.map(({ name }) => name));
  return yield* Effect.forEach(uploads, ({ attachmentId, name }, index) => {
    // Only what was just uploaded: other ids belong to chats.
    const from =
      parseThreadSegmentFromAttachmentId(attachmentId) === PENDING_ATTACHMENT_THREAD_SEGMENT
        ? resolveAttachmentPathById({ attachmentsDir, attachmentId })
        : null;
    return from === null
      ? Effect.fail(new ResearchError({ message: `"${name}" is no longer there. Add it again.` }))
      : Effect.succeed({ from, file: `${SOURCE_FILES}/${names[index]!}` });
  });
});

/** Moves the uploads into the paper. A Word file gets its text beside it, for the agents. */
export const fileUploads = Effect.fn("paperUploads.file")(
  function* (cwd: string, uploads: Effect.Success<ReturnType<typeof findUploads>>) {
    if (uploads.length === 0) return;
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.makeDirectory(path.join(cwd, SOURCE_FILES), { recursive: true });
    for (const { from, file } of uploads) yield* fileSystem.copyFile(from, path.join(cwd, file));
    for (const { from, file } of uploads) {
      const text = yield* DocumentText.resolveExtractedTextPath(from);
      const beside = path.join(cwd, `${file}.txt`);
      if (text !== undefined && !(yield* fileSystem.exists(beside))) {
        yield* fileSystem.copyFile(text, beside);
      }
    }
    // Last, so that nothing is lost when a copy fails.
    yield* Effect.forEach(uploads, ({ from }) => removeAttachmentFiles(fileSystem, from)).pipe(
      Effect.ignore,
    );
  },
  Effect.mapError(
    (error) => new ResearchError({ message: `Could not add your files. ${error.message}` }),
  ),
);
