import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { squashAtomCommandFailure } from "@fihriya/client-runtime/state/runtime";
import { T, useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button, InlineButton } from "../ui/button";
import { toastManager } from "../ui/toast";
import { GitHubAccount, Row, useGitHubAccount } from "./GitHubAccount";

/** Where the paper's history is kept, and who can see it. */
export function PaperHistory({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const gt = useGT();
  const repository = useEnvironmentQuery(
    serverEnvironment.researchRepository({ environmentId, input: { projectId } }),
  );
  const github = useGitHubAccount(environmentId);
  const [busy, setBusy] = useState(false);
  const publish = useAtomCommand(serverEnvironment.publishResearchPaper, { reportFailure: false });
  const setVisibility = useAtomCommand(serverEnvironment.setResearchVisibility, {
    reportFailure: false,
  });
  if (repository.data === null) return null;
  const { url, visibility } = repository.data;

  const act = async (
    action: () => Promise<
      | { readonly _tag: "Success" }
      | ({ readonly _tag: "Failure" } & Parameters<typeof squashAtomCommandFailure>[0])
    >,
    failed: string,
  ) => {
    setBusy(true);
    const result = await action();
    setBusy(false);
    repository.refresh();
    if (result._tag === "Success") return;
    const error = squashAtomCommandFailure(result);
    toastManager.add({
      type: "error",
      title: failed,
      ...(error instanceof Error ? { description: error.message } : {}),
    });
  };

  const change = async () => {
    const target = visibility === "public" ? "private" : "public";
    const agreed = await requestConfirmDialog(
      target === "public"
        ? gt`Make this paper public?\nAnyone will see the draft, the sources list, every review and decision, and all earlier versions. Copies people make stay public even if you change it back.`
        : gt`Make this paper private?\nOnly you and the people you invited on GitHub will see it. Copies people already made stay public.`,
    );
    if (!agreed) return;
    await act(
      () => setVisibility({ environmentId, input: { projectId, visibility: target } }),
      gt`Could not change who sees the paper`,
    );
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm text-muted-foreground">
        <T>History</T>
      </h2>
      <div className="rounded-xl border border-border/60 p-4">
        {url !== null ? (
          <Row
            title={
              <InlineButton render={<a href={url} target="_blank" rel="noreferrer noopener" />}>
                {url.replace(/^https:\/\/github\.com\/|\.git$/g, "")}
                <ExternalLinkIcon aria-hidden className="size-3" />
              </InlineButton>
            }
            detail={
              visibility === "public"
                ? gt`Public. Anyone can see it.`
                : visibility === "private"
                  ? gt`Private. Only you and people you invite can see it.`
                  : gt`GitHub could not be reached.`
            }
            action={
              visibility === null ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || repository.isPending}
                  onClick={() => void change()}
                >
                  {visibility === "public" ? gt`Make private` : gt`Make public`}
                </Button>
              )
            }
          />
        ) : github.state.status === "connected" ? (
          <Row
            title={gt`Only on this computer`}
            detail={gt`A private GitHub repository keeps a copy of every change.`}
            action={
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => publish({ environmentId, input: { projectId } }),
                    gt`Could not create the repository`,
                  )
                }
              >
                {busy ? gt`Creating…` : gt`Create repository`}
              </Button>
            }
          />
        ) : (
          <GitHubAccount environmentId={environmentId} github={github} />
        )}
      </div>
    </section>
  );
}
