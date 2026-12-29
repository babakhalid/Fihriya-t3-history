import { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import { pullRequestFilterProjects } from "@fihriya/client-runtime/pull-request-project-filter";

const cups = EnvironmentId.make("env-cups");
const nucbox = EnvironmentId.make("env-nucbox");
const labels = new Map([
  [cups, "cups"],
  [nucbox, "nucbox-1"],
]);

function project(
  id: string,
  environmentId = nucbox,
  canonicalKey: string | null = "github.com/babakhalid/recursive_research",
) {
  return {
    id: ProjectId.make(id),
    environmentId,
    title: "fihriya",
    workspaceRoot: `/work/${id}`,
    repositoryIdentity: canonicalKey === null ? null : { canonicalKey },
    faviconPath: `${id}/favicon.png`,
  };
}

describe("pull request project filter choices", () => {
  it("collapses three checkouts on one server without dropping another server's copy", () => {
    const projects = [
      project("main"),
      project("worktree-1"),
      project("worktree-2"),
      project("main", cups),
    ];

    const choices = pullRequestFilterProjects(projects, labels);

    expect(choices.map(({ id, environmentId, title }) => ({ id, environmentId, title }))).toEqual([
      { id: "main", environmentId: cups, title: "fihriya · cups" },
      { id: "main", environmentId: nucbox, title: "fihriya · nucbox-1" },
    ]);
    expect(choices[1]?.workspaceRoot).toBe("/work/main");
    expect(choices[1]?.faviconPath).toBe("main/favicon.png");
  });
});
