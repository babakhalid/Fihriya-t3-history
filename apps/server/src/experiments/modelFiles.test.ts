import { expect, it } from "vite-plus/test";

import { connectionId, keyVariable, parseModels, piModels } from "./modelFiles.ts";

it("names each address once, safely for files and variables", () => {
  expect(connectionId("lmstudio", "http://127.0.0.1:1234/v1")).toBe("lmstudio");
  const id = connectionId("openai", "https://My.Lab.example:8000/v1");
  expect([id, keyVariable(id)]).toEqual(["my-lab-example-8000", "FIHRIYA_KEY_MY_LAB_EXAMPLE_8000"]);
});

it("reads what each kind of server says about its models", () => {
  const live = { status: "live", context_length: 1000, supports_tools: false };
  expect(
    parseModels("huggingface", {
      data: [
        { id: "a/b", providers: [live, { ...live, context_length: 2000, supports_tools: true }] },
        { id: "a/gone", providers: [{ status: "error" }] },
      ],
    }),
  ).toEqual([{ id: "a/b", context: 2000, tools: true }]);
  expect(
    parseModels("lmstudio", {
      data: [
        {
          id: "q",
          max_context_length: 9000,
          capabilities: ["tool_use"],
        },
        { id: "text-embedding-nomic", type: "embeddings" },
      ],
    }),
  ).toEqual([{ id: "q", context: 9000, tools: true }]);
  expect(parseModels("openai", { data: [{ id: "x", max_model_len: 8 }, { id: 3 }] })).toEqual([
    { id: "x", context: 8, tools: null },
  ]);
  expect(parseModels("openai", "nonsense")).toEqual([]);
});

it("names keys in Pi's file and never writes them", () => {
  const connection = {
    id: "huggingface",
    source: "huggingface" as const,
    name: "Hugging Face",
    baseUrl: "https://router.huggingface.co/v1",
    models: [{ id: "a/b", context: 100_000, tools: true }],
  };
  const text = piModels([connection], { huggingface: "secret-token" });
  expect(text).not.toContain("secret-token");
  expect(JSON.parse(text).providers.huggingface).toMatchObject({
    apiKey: "$FIHRIYA_KEY_HUGGINGFACE",
    models: [{ id: "a/b", name: "b", contextWindow: 100_000, maxTokens: 16_384 }],
  });
});
