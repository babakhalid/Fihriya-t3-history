import { squashAtomCommandFailure } from "@fihriya/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

const PdfViewer = lazy(() => import("../files/PdfViewer"));
// The text may still be changing, and every print takes a few seconds.
const SETTLED_AFTER_MS = 1_500;

/** The pages exactly as the PDF has them. They are printed again when the text changes. */
export function PaperPreview({
  environmentId,
  projectId,
  contents,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly contents: string;
}) {
  const gt = useGT();
  const [pages, setPages] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const printed = useRef(false);
  const print = useAtomCommand(serverEnvironment.exportResearchPaper, { reportFailure: false });
  const load = useEffectEvent(async (text: string, current: () => boolean) => {
    const input = { projectId, format: "pdf" as const, contents: text };
    const result = await print({ environmentId, input });
    if (!current()) return;
    if (result._tag === "Failure") {
      const cause = squashAtomCommandFailure(result);
      return setError(cause instanceof Error ? cause.message : gt`Try again.`);
    }
    printed.current = true;
    setError(null);
    setPages(
      URL.createObjectURL(
        new Blob([new Uint8Array(result.value.data)], { type: "application/pdf" }),
      ),
    );
  });
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- the server prints the pages, so new text is sent to it once it has settled
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () => void load(contents, () => live),
      printed.current ? SETTLED_AFTER_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [contents]);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- a blob address keeps its bytes until it is released
  useEffect(() => () => void (pages !== null && URL.revokeObjectURL(pages)), [pages]);

  if (error !== null) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setError(null);
            void load(contents, () => true);
          }}
        >
          <T>Try again</T>
        </Button>
      </div>
    );
  }
  const waiting = (
    <p role="status" className="p-6 text-center text-sm text-muted-foreground">
      <T>Preparing the pages…</T>
    </p>
  );
  return pages === null ? (
    waiting
  ) : (
    <div className="flex min-h-0 flex-1 flex-col">
      <Suspense fallback={waiting}>
        <PdfViewer
          key={pages}
          src={pages}
          title={gt`Preview of the paper`}
          isLocalFile
          positionKey={`paper-preview:${projectId}`}
        />
      </Suspense>
    </div>
  );
}
