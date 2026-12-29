import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { RotateCwIcon, UploadIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import type { ComposerFileAttachment } from "../../composerDraftStore";
import { useTheme } from "../../hooks/useTheme";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import {
  releaseDraftAttachment,
  retryAttachmentUpload,
  startAttachmentUpload,
  useAttachmentUploadStore,
} from "../../lib/attachmentUploadQueue";
import {
  attachmentUploadFailureText,
  formatAttachmentUploadProgress,
} from "../../lib/attachmentUploadState";
import { cn, randomUUID } from "../../lib/utils";
import { composerFileAttachmentMimeType } from "../chat/composerAttachmentFiles";
import { PierreEntryIcon } from "../chat/PierreEntryIcon";
import { Button } from "../ui/button";

/** Files for a new paper, chosen or dropped. They upload at once, so making the paper is quick. */
export function PaperUploads({
  environmentId,
  label,
  detail,
  files,
  onAdd,
  onRemove,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly detail: string;
  readonly files: ReadonlyArray<ComposerFileAttachment>;
  readonly onAdd: (files: ReadonlyArray<ComposerFileAttachment>) => void;
  readonly onRemove: (file: ComposerFileAttachment) => void;
}) {
  const gt = useGT();
  const labelId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);

  const add = (chosen: ReadonlyArray<File>) => {
    const added = chosen.map((file): ComposerFileAttachment => ({
      type: "file",
      id: randomUUID(),
      name: file.name.trim() || "file",
      mimeType: composerFileAttachmentMimeType(file),
      sizeBytes: file.size,
      file,
    }));
    for (const image of added) startAttachmentUpload({ environmentId, image });
    onAdd(added);
  };

  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
      <span id={labelId} className="text-sm text-foreground">
        {label}
      </span>
      <div
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 transition-colors",
          dropping ? "border-foreground/50 bg-accent" : "border-border",
        )}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDropping(false);
          add([...event.dataTransfer.files]);
        }}
      >
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{detail}</p>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            add([...(event.currentTarget.files ?? [])]);
            // The same file can be picked again after it is removed.
            event.currentTarget.value = "";
          }}
        />
        <Button
          variant="outline"
          size="sm"
          aria-label={gt`Choose files: ${{ label }}`}
          onClick={() => picker.current?.click()}
        >
          <UploadIcon />
          <T>Choose files</T>
        </Button>
      </div>
      {files.length > 0 ? (
        <ul className="flex flex-col">
          {files.map((file) => (
            <UploadRow
              key={file.id}
              environmentId={environmentId}
              file={file}
              onRemove={() => {
                releaseDraftAttachment(file);
                onRemove(file);
              }}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function UploadRow({
  environmentId,
  file,
  onRemove,
}: {
  readonly environmentId: EnvironmentId;
  readonly file: ComposerFileAttachment;
  readonly onRemove: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const { resolvedTheme } = useTheme();
  const upload = useAttachmentUploadStore((state) => state.uploadsByImageId[file.id]);
  return (
    <li className="flex min-w-0 items-center gap-2 py-1 text-sm">
      <PierreEntryIcon pathValue={file.name} kind="file" theme={resolvedTheme} />
      <span className="min-w-0 flex-1 truncate" dir="auto">
        {file.name}
      </span>
      {upload?.status === "failed" ? (
        <>
          <span role="alert" className="text-xs text-destructive-foreground">
            {attachmentUploadFailureText(upload, m)}
          </span>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Upload ${{ name: file.name }} again`}
            onClick={() => retryAttachmentUpload({ environmentId, image: file })}
          >
            <RotateCwIcon />
          </Button>
        </>
      ) : (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {upload?.status === "uploading"
            ? formatAttachmentUploadProgress(upload.progress)
            : formatAttachmentSize(file.sizeBytes, m, locale)}
        </span>
      )}
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Remove ${{ name: file.name }}`}
        onClick={onRemove}
      >
        <XIcon />
      </Button>
    </li>
  );
}
