import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ResearchExportFormat } from "@t3tools/contracts/research";
import { T, useGT } from "gt-react";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { toastManager } from "../ui/toast";
import { exportName } from "./research.logic";

const TYPES = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
  md: "text/markdown;charset=utf-8",
} as const;

function download(name: string, type: string, data: BlobPart) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Downloads the manuscript as it is on the screen. */
export function ExportMenu({
  environmentId,
  projectId,
  read,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  /** The manuscript as Markdown. */
  readonly read: () => string;
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const exportPaper = useAtomCommand(serverEnvironment.exportResearchPaper, {
    reportFailure: false,
  });
  const save = async (format: ResearchExportFormat) => {
    const contents = read();
    setBusy(true);
    const result = await exportPaper({ environmentId, input: { projectId, format, contents } });
    setBusy(false);
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`The file could not be made`,
        description: error instanceof Error ? error.message : gt`Try again.`,
      });
      return;
    }
    download(exportName(contents, format), TYPES[format], new Uint8Array(result.value.data));
  };
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button size="xs" variant="ghost" disabled={busy}>
            <DownloadIcon />
            <span className="sr-only @lg:not-sr-only">{busy ? gt`Preparing…` : gt`Export`}</span>
          </Button>
        }
      />
      <MenuPopup align="end">
        <MenuItem onClick={() => void save("docx")}>
          <T>Word (.docx)</T>
        </MenuItem>
        <MenuItem onClick={() => void save("pdf")}>
          <T>PDF (.pdf)</T>
        </MenuItem>
        <MenuItem
          onClick={() => {
            const contents = read();
            download(exportName(contents, "md"), TYPES.md, contents);
          }}
        >
          <T>Markdown (.md)</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
