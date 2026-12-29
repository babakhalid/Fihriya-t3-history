import { createFileRoute } from "@tanstack/react-router";

import { NewPaperPage } from "../components/research/NewPaperPage";
import { usePrimaryEnvironmentId } from "../state/environments";

export const Route = createFileRoute("/_chat/papers/new")({ component: NewPaperRoute });

function NewPaperRoute() {
  const environmentId = usePrimaryEnvironmentId();
  return environmentId === null ? null : <NewPaperPage environmentId={environmentId} />;
}
