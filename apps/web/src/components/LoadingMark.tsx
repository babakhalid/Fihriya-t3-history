import type { ReactNode } from "react";

import { FihriyaWordmark } from "./FihriyaWordmark";

// Every mark starts at the page's own time zero, so one that replaces another goes on where it was.
function keepPace(mark: HTMLDivElement | null) {
  for (const animation of mark?.getAnimations({ subtree: true }) ?? []) animation.startTime = 0;
}

/** The infinity with light running along it. The boot splash draws the same one: index.html has its rules. */
function LoadingMark() {
  return (
    <div ref={keepPace} data-loading-mark aria-hidden>
      <FihriyaWordmark />
      <div>
        <i />
        <i />
      </div>
      <div>
        <i />
        <i />
      </div>
    </div>
  );
}

/** The loading mark in the middle of the window, where the boot splash has it, or of the page beside the sidebar. */
export function LoadingScreen({ children }: { readonly children?: ReactNode }) {
  return (
    <div
      role="status"
      className="relative flex h-dvh min-w-0 flex-1 items-center justify-center bg-background text-foreground"
    >
      <LoadingMark />
      {/* Out of the flow, so words never move the mark. */}
      <div className="absolute top-1/2 mt-12 w-full px-6 text-center text-sm text-balance text-muted-foreground">
        {children}
      </div>
    </div>
  );
}
