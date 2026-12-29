// A Pi extension. LM Studio opens a model with room for about 8,000 tokens, and an agent's
// instructions and tools alone need more than 27,000. This opens the model again with more room
// before it answers, unless it has enough.
const PROVIDER = "lmstudio";
const ENOUGH = 32_768;
const SIZES = [65_536, 49_152, ENOUGH];

const call = async (url, body) => {
  const answer = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const said = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(said.error?.message ?? `LM Studio answered ${answer.status}.`);
  return said;
};

/** Opens `model` with as much room as fits. A model that has enough stays as it is. */
export const makeRoom = async (baseUrl, model) => {
  const api = `${baseUrl.replace(/\/v1\/?$/, "")}/api/v1/models`;
  const { models = [] } = await call(api);
  const known = models.find(({ key }) => key === model);
  if (known === undefined) return;
  const most = known.max_context_length ?? SIZES[0];
  const opened = known.loaded_instances ?? [];
  if (opened.some(({ config }) => config.context_length >= Math.min(ENOUGH, most))) return;
  // Two copies of a model rarely fit in the memory together.
  for (const { id } of opened) await call(`${api}/unload`, { instance_id: id });
  let refused;
  for (const size of SIZES) {
    try {
      // It closes after an hour without use, as LM Studio does with the models it opens itself.
      const context = { context_length: Math.min(size, most), ttl_seconds: 3_600 };
      return void (await call(`${api}/load`, { model, ...context }));
    } catch (error) {
      refused = error;
    }
  }
  throw refused;
};

export default function lmStudioRoom(pi) {
  pi.on("before_agent_start", async (_event, ctx) => {
    if (ctx.model?.provider === PROVIDER) await makeRoom(ctx.model.baseUrl, ctx.model.id);
  });
}
