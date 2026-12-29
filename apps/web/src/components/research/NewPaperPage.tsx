import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { isElectron } from "../../env";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { PaperWizard } from "./PaperWizard";

/** The frame of a setup page: one readable column under the titlebar strip. */
export function SetupPage({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, label)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {/* The desktop window only moves where CSS opts in, so keep a titlebar strip. */}
        {isElectron ? <WorkspacePageHeader electron /> : null}
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 pt-8 pb-8 sm:pt-14">
            {children}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

export function NewPaperPage({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  return (
    <SetupPage label={gt`New paper`}>
      <PaperWizard
        environmentId={environmentId}
        onCreated={(projectId) =>
          navigate({
            to: "/papers/$environmentId/$projectId",
            params: { environmentId, projectId },
            replace: true,
          })
        }
      />
    </SetupPage>
  );
}
