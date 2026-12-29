import type { EnvironmentId } from "@fihriya/contracts/baseSchemas";
import { msg, T, useGT } from "gt-react";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import * as Option from "effect/Option";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { sourceControlEnvironment } from "../../state/sourceControl";
import { DeviceCode } from "../settings/SourceControlAppSignInSettings";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

const DEVICE_PAGE = "https://github.com/login/device";

export type GitHubAccountState =
  | { readonly status: "checking" | "missing" | "signedOut" }
  | { readonly status: "connected"; readonly account: string | null };

/** Whether this computer can make GitHub repositories, and as whom. */
export function useGitHubAccount(environmentId: EnvironmentId) {
  const discovery = useEnvironmentQuery(
    sourceControlEnvironment.discovery({ environmentId, input: {} }),
  );
  const github = discovery.data?.sourceControlProviders.find((item) => item.kind === "github");
  const state: GitHubAccountState =
    discovery.data === null && discovery.error === null
      ? { status: "checking" }
      : github?.status !== "available"
        ? { status: "missing" }
        : github.auth.status === "authenticated"
          ? { status: "connected", account: Option.getOrNull(github.auth.account) }
          : { status: "signedOut" };
  return { state, refresh: discovery.refresh, refreshing: discovery.isPending };
}

/** The researcher's GitHub account: who is signed in, or the way to sign in. */
export function GitHubAccount({
  environmentId,
  github,
}: {
  readonly environmentId: EnvironmentId;
  readonly github: ReturnType<typeof useGitHubAccount>;
}) {
  const gt = useGT();
  // Counts the sign-ins, since each has its own code. Zero is none yet.
  const [attempt, setAttempt] = useState(0);
  const { state, refresh, refreshing } = github;

  if (state.status === "checking") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Spinner /> <T>Looking for your GitHub account…</T>
      </p>
    );
  }
  if (state.status === "connected") {
    return (
      <Row
        title={state.account ?? gt`GitHub`}
        detail={gt`Your GitHub account on this computer`}
        action={
          <span className="flex items-center gap-1.5 text-sm text-success-foreground">
            <CheckIcon aria-hidden className="size-4" /> <T>Connected</T>
          </span>
        }
      />
    );
  }
  if (state.status === "missing") {
    return (
      <Row
        title={gt`Install the GitHub CLI`}
        detail={gt`Fihriya uses GitHub's own tool to sign you in. It is free.`}
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={refreshing} onClick={refresh}>
              <T>Check again</T>
            </Button>
            <Button
              size="sm"
              render={<a href="https://cli.github.com" target="_blank" rel="noreferrer noopener" />}
            >
              <T>Get it</T>
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </Button>
          </div>
        }
      />
    );
  }
  if (attempt === 0) {
    return (
      <Row
        title={gt`Connect your GitHub account`}
        detail={gt`You approve it on github.com. No account yet? You can create one there.`}
        action={
          <Button size="sm" onClick={() => setAttempt(1)}>
            <T>Connect GitHub</T>
          </Button>
        }
      />
    );
  }
  return (
    <SignIn
      key={attempt}
      environmentId={environmentId}
      attempt={attempt}
      onConnected={refresh}
      onCancel={() => setAttempt(0)}
      onRetry={() => setAttempt(attempt + 1)}
    />
  );
}

function SignIn({
  environmentId,
  attempt,
  onConnected,
  onCancel,
  onRetry,
}: {
  readonly environmentId: EnvironmentId;
  readonly attempt: number;
  readonly onConnected: () => void;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
}) {
  const gt = useGT();
  const signIn = useEnvironmentQuery(
    serverEnvironment.researchGitHubSignIn({ environmentId, input: { attempt } }),
  );
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    timeout: 1500,
    target: {
      target: "sign-in code",
      unavailableMessage: msg("Clipboard API is unavailable while copying sign-in code."),
      failureMessage: msg("Failed to copy sign-in code to the clipboard."),
    },
  });
  const event = signIn.data;
  const connected = event?.status === "connected";
  const reportConnected = useEffectEvent(onConnected);
  // oxlint-disable-next-line fihriya/no-unreasoned-state-sync -- the sign-in ends on github.com, outside React, and the account is then read again
  useEffect(() => {
    if (connected) reportConnected();
  }, [connected]);

  const failure = event?.status === "failed" ? event.detail : signIn.error;
  if (failure !== null) {
    return (
      <Row
        title={gt`GitHub is not connected`}
        detail={failure}
        action={
          <Button size="sm" onClick={onRetry}>
            <T>Try again</T>
          </Button>
        }
      />
    );
  }
  if (event?.status !== "code") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Spinner />{" "}
        {connected ? gt`Connected. Reading your account…` : gt`Asking GitHub for a code…`}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        <T>Enter this code on github.com. This page continues by itself.</T>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <DeviceCode code={event.code} />
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={isCopied ? gt`Copied` : gt`Copy code`}
          onClick={() => copyToClipboard(event.code, undefined)}
        >
          {isCopied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
        </Button>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            <T>Cancel</T>
          </Button>
          <Button
            size="sm"
            render={<a href={DEVICE_PAGE} target="_blank" rel="noreferrer noopener" />}
            onClick={() => copyToClipboard(event.code, undefined)}
          >
            <T>Copy code & open GitHub</T>
            <ExternalLinkIcon aria-hidden className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A line of settings: what it is on the left, what can be done on the right. */
export function Row({
  title,
  detail,
  action,
}: {
  readonly title: ReactNode;
  readonly detail: ReactNode;
  readonly action: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-sm text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      {action}
    </div>
  );
}
