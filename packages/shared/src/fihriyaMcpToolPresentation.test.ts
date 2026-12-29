import { describe, expect, it } from "vite-plus/test";

import {
  FIHRIYA_MCP_TOOL_NAMES,
  resolveFihriyaMcpSummaryAction,
  resolveFihriyaMcpToolPresentation,
} from "./fihriyaMcpToolPresentation.ts";

describe("resolveFihriyaMcpToolPresentation", () => {
  it("recognizes every Fihriya tool across provider prefixes and completion suffixes", () => {
    for (const tool of FIHRIYA_MCP_TOOL_NAMES) {
      const presentation = resolveFihriyaMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__fihriya-app__",
        "mcp__fihriya_app__",
        "mcp__fihriya__",
        "Fihriya-app.",
        "fihriya.",
        "fihriya-app-direct.",
        "mcp__fihriya_app_direct__",
        "fihriya_app/",
        "fihriya:",
        "mcp_fihriya-app_",
        "Fihriya ",
        "fihriya-app · ",
      ]) {
        expect(resolveFihriyaMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveFihriyaMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });
});

describe("resolveFihriyaMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(
      resolveFihriyaMcpSummaryAction("mcp__fihriya-app__fihriya_queue", { action: "list" }),
    ).toBe("queue-list");
    expect(resolveFihriyaMcpSummaryAction("fihriya_queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveFihriyaMcpSummaryAction("fihriya_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveFihriyaMcpSummaryAction("fihriya_thread_configure", {})).toBe(
      "thread-configuration",
    );
    expect(
      resolveFihriyaMcpSummaryAction("fihriya_thread_configure", {
        toolName: "fihriya_thread_configure",
        args: { modelSelection: { provider: "codex", model: "gpt-5" } },
      }),
    ).toBe("thread-configure");
    expect(resolveFihriyaMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveFihriyaMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
