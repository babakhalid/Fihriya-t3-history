import { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { createFileRoute } from "@tanstack/react-router";

import { PaperChat } from "../components/research/PaperChat";

export const Route = createFileRoute("/_chat/papers/$environmentId/$projectId")({
  component: PaperRoute,
});

function PaperRoute() {
  const { environmentId, projectId } = Route.useParams();
  return (
    <PaperChat
      key={projectId}
      environmentId={EnvironmentId.make(environmentId)}
      projectId={ProjectId.make(projectId)}
    />
  );
}
