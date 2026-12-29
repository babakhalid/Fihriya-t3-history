import { T } from "gt-react";

import {
  ReadOnlyComposerBar,
  ReadOnlyComposerLead,
  ReadOnlyComposerStatus,
} from "../chat/ReadOnlyComposerBar";

/** Stands where the composer would in a team agent's thread: the researcher talks to its lead. */
export function TeamAgentBar({ modelLabel }: { readonly modelLabel: string }) {
  return (
    <ReadOnlyComposerBar>
      <ReadOnlyComposerLead>
        <span className="min-w-0 truncate font-medium text-foreground">{modelLabel}</span>
      </ReadOnlyComposerLead>
      <ReadOnlyComposerStatus>
        <T>Led by the Orchestrator. Tell it what to change.</T>
      </ReadOnlyComposerStatus>
    </ReadOnlyComposerBar>
  );
}
