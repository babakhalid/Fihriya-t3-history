import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ProviderInstanceId } from "@fihriya/contracts/providerInstance";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { completeOnboarding } from "../../onboarding/firstRun";
import { cn } from "../../lib/utils";
import { useEnvironmentIdentities, usePrimaryEnvironmentId } from "../../state/environments";
import { FihriyaWordmark } from "../FihriyaWordmark";
import { SetupPage } from "../research/NewPaperPage";
import { PaperWizard } from "../research/PaperWizard";
import { AgentsSection } from "./WelcomePage";

// Once for each visit: coming back from the settings goes straight to the steps.
let greeted = false;

/** The mark draws itself where the loading mark was. Any key or press goes on to the steps. */
function Greeting({ onDone }: { readonly onDone: () => void }) {
  const gt = useGT();
  return (
    <button
      type="button"
      autoFocus
      aria-label={gt`Skip the greeting`}
      className="fixed inset-0 z-50 flex cursor-default flex-col items-center justify-center text-foreground outline-none"
      onClick={onDone}
      onKeyDown={onDone}
    >
      <FihriyaWordmark aria-hidden className="absolute w-22 opacity-16" />
      <FihriyaWordmark aria-hidden className="w-22 *:animate-mark-draw *:[stroke-dasharray:1]" />
      <span
        className="absolute top-1/2 mt-12 animate-greet text-2xl font-semibold tracking-tight"
        onAnimationEnd={onDone}
      >
        <T>Welcome to Fihriya</T>
      </span>
    </button>
  );
}

/** Moves the mark from where it was drawn, the middle of the window, to its place. */
function glideFromMiddle(mark: SVGSVGElement | null) {
  if (mark === null) return undefined;
  const { x, y, width, height } = mark.getBoundingClientRect();
  const dx = window.innerWidth / 2 - (x + width / 2);
  const dy = window.innerHeight / 2 - (y + height / 2);
  const glide = mark.animate(
    { transform: [`translate(${dx}px, ${dy}px) scale(${88 / width})`, "none"] },
    { duration: 600, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
  return () => glide.cancel();
}

/** First run: a greeting, the agents on this computer, then the wizard for the first paper. */
export function ResearchWelcomePage({
  environmentId,
  setupInstanceId,
  onDone,
}: {
  readonly environmentId: EnvironmentId;
  readonly setupInstanceId: ProviderInstanceId | undefined;
  readonly onDone: (projectId?: ProjectId) => void | Promise<void>;
}) {
  const gt = useGT();
  const [greeting, setGreeting] = useState(
    () =>
      !greeted &&
      setupInstanceId === undefined &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [glide] = useState(greeting);
  const isPrimary = usePrimaryEnvironmentId() === environmentId;
  const label =
    useEnvironmentIdentities().find((environment) => environment.environmentId === environmentId)
      ?.label ?? gt`this computer`;
  const finish = async (projectId?: ProjectId) => {
    await completeOnboarding();
    await onDone(projectId);
  };
  return (
    <SetupPage label={gt`Welcome`}>
      {greeting ? (
        <Greeting
          onDone={() => {
            greeted = true;
            setGreeting(false);
          }}
        />
      ) : (
        <FihriyaWordmark
          ref={glide ? glideFromMiddle : undefined}
          aria-hidden
          className="relative z-10 mb-8 h-5 w-auto self-start text-foreground"
        />
      )}
      {/* Mounted under the greeting, so the agents are checked by the time it ends. */}
      <div
        inert={greeting}
        className={cn(
          "flex flex-1 flex-col",
          greeting ? "opacity-0" : "motion-safe:animate-rise-next",
        )}
      >
        <PaperWizard
          environmentId={environmentId}
          agents={
            <AgentsSection
              environmentId={environmentId}
              label={label}
              isPrimary={isPrimary}
              setupInstanceId={setupInstanceId}
              onImportSourceEnabled={() => {}}
            />
          }
          onCreated={finish}
          onSkip={() => void finish()}
        />
      </div>
    </SetupPage>
  );
}
