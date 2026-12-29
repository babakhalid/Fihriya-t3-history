// oxlint-disable-next-line effecttsgo/node-builtin-import -- a stand-in for LM Studio's server.
import * as NodeHttp from "node:http";

import { expect, it } from "vite-plus/test";

import { makeRoom } from "./lmStudioRoom.raw.js";

/** What LM Studio is asked when it has this much room open and refuses more than `fits`. */
const askedFor = async (open: number | null, fits: number) => {
  const asked: Array<unknown> = [];
  const server = NodeHttp.createServer((request, response) => {
    let text = "";
    request.on("data", (part) => (text += part));
    request.on("end", () => {
      const body = text ? JSON.parse(text) : null;
      if (body) asked.push(body.instance_id ?? body.context_length);
      const refused = body?.context_length > fits;
      response.writeHead(refused ? 500 : 200);
      response.end(
        JSON.stringify(
          refused
            ? { error: { message: "too large" } }
            : {
                models: [
                  {
                    key: "m",
                    max_context_length: 131_072,
                    loaded_instances:
                      open === null ? [] : [{ id: "m:1", config: { context_length: open } }],
                  },
                ],
              },
        ),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { readonly port: number };
  const error = await makeRoom(`http://127.0.0.1:${port}/v1`, "m").then(
    () => null,
    (cause: Error) => cause.message,
  );
  server.close();
  return { asked, error };
};

it("opens a model again with the most room that fits", async () => {
  expect(await askedFor(8_192, 50_000)).toEqual({ asked: ["m:1", 65_536, 49_152], error: null });
  expect(await askedFor(null, 100_000)).toEqual({ asked: [65_536], error: null });
});

it("leaves a model with enough room, and says why when none fits", async () => {
  expect(await askedFor(40_000, 100_000)).toEqual({ asked: [], error: null });
  expect((await askedFor(null, 1_000)).error).toBe("too large");
});
