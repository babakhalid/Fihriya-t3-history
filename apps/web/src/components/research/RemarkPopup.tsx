import type { ResearchRemark } from "@t3tools/contracts/research";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Popover, PopoverPopup } from "../ui/popover";
import { Textarea } from "../ui/textarea";

/** Where the marked text is, for a popup that no button opened. */
export interface RemarkAnchor {
  readonly getBoundingClientRect: () => DOMRect;
}

/** Writes a remark on the marked text, or changes one that is there. */
export function RemarkPopup({
  anchor,
  remark,
  onSave,
  onResolve,
  onDelete,
  onClose,
}: {
  readonly anchor: RemarkAnchor;
  readonly remark?: ResearchRemark | undefined;
  readonly onSave: (note: string) => void;
  readonly onResolve?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [note, setNote] = useState(remark?.note ?? "");
  const save = () => {
    onSave(note.trim());
    onClose();
  };
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* Focus stays on the text, so the marked passage can still be copied. */}
      <PopoverPopup anchor={anchor} width="md" padding="compact" initialFocus={false}>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Textarea
            size="sm"
            rows={2}
            value={note}
            maxLength={8000}
            aria-label={gt`Remark`}
            placeholder={gt`What should the team know?`}
            onChange={(event) => setNote(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                save();
              }
            }}
          />
          <div className="flex items-center justify-end gap-2">
            {onDelete ? (
              <Button
                size="xs"
                variant="ghost-muted"
                className="mr-auto"
                onClick={() => {
                  onDelete();
                  onClose();
                }}
              >
                <T>Delete</T>
              </Button>
            ) : null}
            {onResolve ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  onResolve();
                  onClose();
                }}
              >
                {remark?.resolved ? gt`Reopen` : gt`Resolve`}
              </Button>
            ) : null}
            <Button type="submit" size="xs">
              {remark ? gt`Save` : note.trim() === "" ? gt`Highlight` : gt`Add remark`}
            </Button>
          </div>
        </form>
      </PopoverPopup>
    </Popover>
  );
}
