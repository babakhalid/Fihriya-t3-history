// The files and names behind connected models, without any reading or writing.
import type { FoundModel, ModelConnection, ModelSource } from "@t3tools/contracts/experiment";

const MODELS_MAX = 2_000;

/** One connection for each address, with a name that is safe in files and variables. */
export const connectionId = (source: ModelSource, baseUrl: string) =>
  source === "openai"
    ? baseUrl
        .replace(/^https?:\/\//, "")
        .replace(/\/v1$/, "")
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, "-")
        .replaceAll(/^-+|-+$/g, "")
        .slice(0, 40)
        .replace(/-$/, "") || "openai"
    : source;

export const keyVariable = (id: string) =>
  `FIHRIYA_KEY_${id.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_")}`;

const record = (value: unknown) =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

/** The chat models in a server's answer. Each server says in its own way what a model can do. */
export const parseModels = (source: ModelSource, answer: unknown): ReadonlyArray<FoundModel> => {
  const { data } = record(answer);
  if (!Array.isArray(data)) return [];
  return data.slice(0, MODELS_MAX).flatMap((entry): ReadonlyArray<FoundModel> => {
    const model = record(entry);
    const { id } = model;
    if (typeof id !== "string" || id.trim() === "" || id.length > 300) return [];
    if (model.type === "embeddings" || /(^|[-/])(text-)?embed/i.test(id)) return [];
    if (source === "huggingface") {
      const live = (Array.isArray(model.providers) ? model.providers : [])
        .map(record)
        .filter((provider) => provider.status === "live");
      if (live.length === 0) return [];
      const contexts = live.flatMap((provider) => number(provider.context_length) ?? []);
      return [
        {
          id,
          context: contexts.length > 0 ? Math.max(...contexts) : null,
          tools: live.some((provider) => provider.supports_tools === true),
        },
      ];
    }
    return [
      {
        id,
        // LM Studio, vLLM, llama.cpp and OpenRouter, in this order.
        context:
          number(model.max_context_length) ??
          number(model.max_model_len) ??
          number(record(model.meta).n_ctx) ??
          number(model.context_length),
        tools: Array.isArray(model.capabilities) ? model.capabilities.includes("tool_use") : null,
      },
    ];
  });
};

// Servers that do not say how much a model can read are assumed to manage this much.
const CONTEXT_UNKNOWN = 32_768;
// What `lmStudioRoom.raw.js` asks for at most. More would fill the memory of most computers.
const LM_STUDIO_CONTEXT = 65_536;

/** Pi's `models.json`. Keys are named here and not written. */
export const piModels = (
  connections: ReadonlyArray<ModelConnection>,
  keys: Readonly<Record<string, string>>,
) => {
  const providers = Object.fromEntries(
    connections.map(({ id, source, name, baseUrl, models }) => [
      id,
      {
        name,
        baseUrl,
        api: "openai-completions",
        // Pi leaves out models without a key, also those that need none.
        apiKey: id in keys ? `$${keyVariable(id)}` : "none",
        // Only OpenAI itself knows these two.
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: models.map((model) => {
          const context = model.context ?? CONTEXT_UNKNOWN;
          const contextWindow =
            source === "lmstudio" ? Math.min(context, LM_STUDIO_CONTEXT) : context;
          return {
            id: model.id,
            name: model.id.split("/").at(-1),
            contextWindow,
            maxTokens: Math.min(16_384, Math.floor(contextWindow / 2)),
          };
        }),
      },
    ]),
  );
  return `${JSON.stringify({ providers }, null, 2)}\n`;
};
