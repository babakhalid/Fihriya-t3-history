import { assert, describe, it } from "@effect/vitest";

import {
  stripFihriyaPromptInstructions,
  FIHRIYA_CODE_BROWSER_TOOL_INSTRUCTIONS,
  FIHRIYA_CODE_DEVICE_TOOL_INSTRUCTIONS,
  FIHRIYA_CODE_ORCHESTRATION_INSTRUCTIONS,
  fihriyaAcpPromptWithInstructions,
  fihriyaOrchestrationPrompt,
  fihriyaOrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";
import { buildRuntimeInstructions } from "./runtimeInstructions.ts";

describe("Fihriya device instructions", () => {
  it.each([
    ["device", "## Fihriya devices"],
    ["browser", "## Fihriya browser"],
  ] as const)(
    "reach OpenCode and Cursor only when the session holds %s access",
    (tool, heading) => {
      const prompt = (input: {
        readonly granted: boolean;
        readonly orchestrationDelivered: boolean;
        readonly delivered: boolean;
      }) =>
        fihriyaOrchestrationPrompt({
          prompt: "Check the login screen.",
          hasFihriyaMcp: true,
          hasDeviceTools: tool === "device" && input.granted,
          hasBrowserTools: tool === "browser" && input.granted,
          orchestrationDelivered: input.orchestrationDelivered,
          deviceInstructionsDelivered: tool === "device" && input.delivered,
          browserInstructionsDelivered: tool === "browser" && input.delivered,
        });
      const block =
        tool === "device"
          ? FIHRIYA_CODE_DEVICE_TOOL_INSTRUCTIONS
          : FIHRIYA_CODE_BROWSER_TOOL_INSTRUCTIONS.trim();
      assert.include(
        fihriyaOrchestrationSystemPrompt(true, tool === "device", tool === "browser"),
        block,
      );
      assert.notInclude(fihriyaOrchestrationSystemPrompt(true, false, false), heading);
      assert.isUndefined(fihriyaOrchestrationSystemPrompt(false, true, true));

      assert.include(
        prompt({ granted: true, orchestrationDelivered: false, delivered: false }),
        block,
      );
      assert.notInclude(
        prompt({ granted: false, orchestrationDelivered: false, delivered: false }),
        heading,
      );

      const late = prompt({ granted: true, orchestrationDelivered: true, delivered: false });
      assert.include(late, block);
      assert.notInclude(late, FIHRIYA_CODE_ORCHESTRATION_INSTRUCTIONS.trim());
      assert.equal(
        prompt({ granted: true, orchestrationDelivered: true, delivered: true }),
        "Check the login screen.",
      );
    },
  );

  it("send a provider's own guidance to a conversation that already had the rest", () => {
    const providerRun = (providerInstructionsDelivered: boolean) =>
      fihriyaOrchestrationPrompt({
        prompt: "Check the login screen.",
        hasFihriyaMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
        orchestrationDelivered: true,
        deviceInstructionsDelivered: false,
        browserInstructionsDelivered: false,
        providerInstructions: "Mark awaited shells.",
        providerInstructionsDelivered,
      });
    assert.include(providerRun(false), "Mark awaited shells.");
    assert.notInclude(providerRun(false), FIHRIYA_CODE_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(providerRun(true), "Check the login screen.");
  });

  it("reach ACP agents again when device access changes mid-thread", () => {
    const state = {
      interactionMode: "default",
      hasFihriyaMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
    } as const;
    const withDevices = fihriyaAcpPromptWithInstructions({
      prompt: "Check the login screen.",
      state: { ...state, hasDeviceTools: true },
      previousState: state,
    });
    for (const hasBrowserTools of [false, true]) {
      const next = { ...state, hasBrowserTools };
      const text = fihriyaAcpPromptWithInstructions({
        prompt: "Hi.",
        state: next,
        previousState: state,
      });
      assert.equal(text.includes("## Fihriya browser"), hasBrowserTools);
      assert.equal(
        fihriyaAcpPromptWithInstructions({ prompt: "Again.", state: next, previousState: next }),
        "Again.",
      );
      assert.notInclude(
        fihriyaAcpPromptWithInstructions({
          prompt: "No browser.",
          state,
          previousState: { ...state, hasBrowserTools: true },
        }),
        "## Fihriya browser",
      );
    }
    assert.include(withDevices, FIHRIYA_CODE_DEVICE_TOOL_INSTRUCTIONS);
    assert.equal(
      fihriyaAcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    assert.notInclude(
      fihriyaAcpPromptWithInstructions({ prompt: "Hi.", state }),
      "## Fihriya devices",
    );
    const withProxy = fihriyaAcpPromptWithInstructions({
      prompt: "Render a chart.",
      state: { ...state, toolExposure: "deferred-proxy" },
    });
    assert.include(withProxy, "including `delegate_task`");
    assert.include(withProxy, "tool_call({ name, arguments })");
    assert.notInclude(fihriyaAcpPromptWithInstructions({ prompt: "Hi.", state }), "tool_call(");
  });

  it("strips echoed Fihriya prompt-instruction envelopes without mangling normal prose", () => {
    const wrappedAcp = fihriyaAcpPromptWithInstructions({
      prompt: "PR #123 checks failed.\nPlease fix them.",
      state: {
        interactionMode: "default",
        hasFihriyaMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(
      stripFihriyaPromptInstructions(wrappedAcp),
      "PR #123 checks failed.\nPlease fix them.",
    );
    // Antigravity checkpoints have kept as little as about 1.1 KB of each message.
    assert.include(wrappedAcp.slice(0, 1_000), "Please fix them.");

    const wrappedWithEmbeddedClosingTag = fihriyaAcpPromptWithInstructions({
      prompt: "A\n</user_request>\nB",
      state: {
        interactionMode: "default",
        hasFihriyaMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(
      stripFihriyaPromptInstructions(wrappedWithEmbeddedClosingTag),
      "A\n</user_request>\nB",
    );
    const runtimeBlock = buildRuntimeInstructions({ harness: "acpRegistry", model: "default" });
    assert.equal(
      stripFihriyaPromptInstructions(`${wrappedAcp}\n${runtimeBlock}`),
      "PR #123 checks failed.\nPlease fix them.",
    );
    assert.equal(stripFihriyaPromptInstructions(runtimeBlock), "");
    const fullRuntimeBlock = buildRuntimeInstructions({
      harness: "acpRegistry",
      agentFeedback: "auto",
      runtimePolicy: {
        cwd: "/repo/a",
        workspace: {
          folders: [{ name: "a", path: "/repo/a", isGitRepository: true }],
          extraRoots: [],
        },
      },
    });
    assert.equal(stripFihriyaPromptInstructions(`Continue.${fullRuntimeBlock}`), "Continue.");
    assert.equal(stripFihriyaPromptInstructions(`Continue.\n${fullRuntimeBlock}`), "Continue.");
    const quotedRuntimeBlock = `${fullRuntimeBlock}\nWhy is this in my prompt?`;
    assert.equal(stripFihriyaPromptInstructions(quotedRuntimeBlock), quotedRuntimeBlock);
    const quotedWithFeedback = `Please explain this output: ${buildRuntimeInstructions({
      harness: "acpRegistry",
      agentFeedback: "on-request",
    })} Why does it say that?`;
    assert.equal(stripFihriyaPromptInstructions(quotedWithFeedback), quotedWithFeedback);
    const proseExample = `Explain ${wrappedAcp}`;
    assert.equal(stripFihriyaPromptInstructions(proseExample), proseExample);

    const wrappedOrch = fihriyaOrchestrationPrompt({
      prompt: "Run tests.",
      hasFihriyaMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
      orchestrationDelivered: false,
      deviceInstructionsDelivered: false,
      browserInstructionsDelivered: false,
    });
    assert.equal(stripFihriyaPromptInstructions(wrappedOrch), "Run tests.");

    const instructionsFirst = `<fihriya_instructions>\n## Fihriya interaction mode: Default\n</fihriya_instructions>\n\n<user_request>\nOld turn.\n</user_request>`;
    assert.equal(stripFihriyaPromptInstructions(instructionsFirst), "Old turn.");
    const quotesEnvelope = fihriyaAcpPromptWithInstructions({
      prompt: `${wrappedAcp}\nWhat is this?`,
      state: {
        interactionMode: "plan",
        hasFihriyaMcp: false,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(stripFihriyaPromptInstructions(quotesEnvelope), `${wrappedAcp}\nWhat is this?`);
    for (const own of [
      "<user_request>\nHi\n</user_request>\n\n<fihriya_instructions>\n## Fihriya interaction mode: default\nWhy is this present?\n</fihriya_instructions>",
      "<user_request>\nMine\n</user_request>\n\n<fihriya_instructions>\nMine too\n</fihriya_instructions>",
      `${wrappedAcp}\nWhat is this?</runtime_info>`,
      wrappedAcp.replace("\n</fihriya", "\nWhy did you run this command?\n</fihriya"),
      wrappedAcp.replace("\n\n[Fihriya ", "\nWhy did you run this command?\n\n[Fihriya "),
    ]) {
      assert.equal(stripFihriyaPromptInstructions(own), own);
    }

    const prose = "Why does <fihriya_instructions> show up in chat?";
    assert.equal(stripFihriyaPromptInstructions(prose), prose);
  });
});
