import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowStep } from "@t3tools/contracts/workflow";
import { describe, expect, it } from "vite-plus/test";

import {
  agentActivity,
  latestChat,
  defaultTeam,
  exportName,
  roundsOf,
  teamWork,
} from "./research.logic";

const step = (name: string, fields: Partial<WorkflowStep> = {}): WorkflowStep => ({
  name,
  kind: "agent",
  status: "completed",
  attempts: 1,
  detail: null,
  threadId: `thread-${name}`,
  environmentId: null,
  result: null,
  said: null,
  startedAt: "2026-01-01T00:00:00.000Z",
  endedAt: null,
  ...fields,
});

describe("roundsOf", () => {
  it("reads rounds newest first, with the review and the decision", () => {
    const rounds = roundsOf([
      step("round", { kind: "step" }),
      step("author/R001", { result: { summary: "Drafted", needs: [] } }),
      step("librarian/R001"),
      step("reviewer/R001", { result: { verdict: "revise", summary: "Not yet", findings: [] } }),
      step("decision/R001", { kind: "ask", result: { choice: "Revise", reason: "Shorter" } }),
      step("author/R002", { status: "running" }),
    ]);
    expect(rounds.map((round) => round.name)).toEqual(["R002", "R001"]);
    expect(rounds[0]?.roles.author.status).toBe("working");
    expect(rounds[0]?.roles.librarian.status).toBe("idle");
    expect(rounds[1]).toMatchObject({
      written: "Drafted",
      verdict: "revise",
      decision: { choice: "Revise", reason: "Shorter" },
    });
    // A long review comes cut, as text.
    const cut = '{"verdict":"revise","summary":"Much to s…';
    expect(roundsOf([step("reviewer/R001", { result: cut })])[0]?.verdict).toBe("revise");
    expect(teamWork(rounds).librarian).toEqual({
      status: "done",
      threadId: "thread-librarian/R001",
    });
  });
});

describe("exportName", () => {
  it("names the file after the title, without what a file name cannot hold", () => {
    expect(exportName("# Can *it* work ? A/B: a test\n\nText", "pdf")).toBe(
      "Can it work A B a test.pdf",
    );
    expect(exportName("No title", "md")).toBe("paper.md");
  });
});

describe("defaultTeam", () => {
  it("gives the reviewer another provider when there is one", () => {
    const [a, b] = ["claude", "codex"].map((id) => ({ instanceId: id as never, model: id }));
    expect(defaultTeam([a!, b!])).toEqual({ author: a, reviewer: b, librarian: a });
    expect(defaultTeam([a!])).toEqual({ author: a, reviewer: a, librarian: a });
    expect(defaultTeam([])).toBeNull();
  });
});

describe("a stopped run", () => {
  it("shows its open work as stopped, and keeps what was finished", () => {
    const step = (name: string, status: string) =>
      ({ name, status, result: null, threadId: null }) as unknown as WorkflowStep;
    const steps = [step("author/R001", "completed"), step("reviewer/R001", "failed")];
    const [stopped] = roundsOf(steps, "cancelled");
    expect(stopped?.stopped).toBe(true);
    expect(stopped?.roles.author.status).toBe("done");
    expect(stopped?.roles.reviewer.status).toBe("stopped");
    expect(roundsOf(steps, "paused")[0]?.roles.reviewer.status).toBe("failed");
  });
});

describe("latestChat", () => {
  it("opens the researcher's last chat, never a newer thread of the team", () => {
    const environmentId = EnvironmentId.make("here");
    const projectId = ProjectId.make("paper");
    const thread = (id: string, updatedAt: string, more: object = {}) =>
      ({
        id,
        environmentId,
        projectId,
        updatedAt,
        lineage: { parentThreadId: null, relationshipToParent: null },
        ...more,
      }) as unknown as EnvironmentThreadShell;
    const threads = [
      thread("old chat", "2026-12-27T10:00:00Z"),
      thread("chat", "2026-12-27T11:00:00Z"),
      thread("author", "2026-12-27T12:00:00Z", { workflowRun: { runId: "run" } }),
      thread("side", "2026-12-27T13:00:00Z", {
        lineage: { sideChat: true, parentThreadId: "chat" },
      }),
      thread("other paper", "2026-12-27T14:00:00Z", { projectId: "other" }),
    ];
    expect(latestChat(threads, environmentId, projectId)?.id).toBe("chat");
    expect(latestChat(threads.slice(2), environmentId, projectId)).toBeUndefined();
  });
});

describe("agentActivity", () => {
  it("shows the step an agent is on, then the last thing it said", () => {
    const thread = (status: string) =>
      ({
        turnItems: [
          { status: "completed", title: "Read the rules" },
          { status, title: "Search arXiv" },
        ],
        messages: [
          { role: "assistant", text: "I filed **40** sources.\n\nMore below." },
          { role: "user", text: "Go on" },
        ],
      }) as unknown as Parameters<typeof agentActivity>[0];
    expect(agentActivity(thread("running"))).toBe("Search arXiv");
    expect(agentActivity(thread("completed"))).toBe("I filed 40 sources.");
    expect(agentActivity(null)).toBeNull();
  });
});
