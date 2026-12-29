import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@fihriya/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ModelConnections from "./ModelConnections.ts";

const INPUT = {
  source: "openai" as const,
  name: "Lab",
  baseUrl: "https://lab.example/v1/",
  apiKey: "secret-token",
  models: [{ id: "a/b", context: null, tools: null }],
};

/** What the saved agent entry says after the app starts with its Pi at `pi`. */
const startedWith = (pi: string, saved: string | undefined) =>
  Effect.gen(function* () {
    const written = yield* Deferred.make<unknown>();
    const layer = ModelConnections.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ServerSettings.ServerSettingsService, {
            ready: Effect.void,
            getSettings: Effect.succeed({
              providerInstances:
                saved === undefined ? {} : { connectedModels: { config: { binaryPath: saved } } },
            }),
            updateProviderInstance: (mutation: unknown) => Deferred.succeed(written, mutation),
          } as unknown as ServerSettings.ServerSettingsService["Service"]),
          Layer.succeed(ProviderRegistry.ProviderRegistry, {
            refreshInstance: () => Effect.succeed([]),
          } as unknown as ProviderRegistry.ProviderRegistry["Service"]),
          Layer.succeed(HostProcess.Environment, { FIHRIYA_PI: pi }),
          FetchHttpClient.layer,
          ServerSecretStore.layer,
        ),
      ),
      Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "connected-models-" })),
    );
    return yield* Effect.gen(function* () {
      const connections = yield* ModelConnections.ModelConnections;
      if (saved === undefined) yield* connections.connect(INPUT);
      return {
        mutation: yield* Deferred.await(written),
        access: saved === undefined ? yield* connections.access(["lab-example/a/b"]) : undefined,
      };
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)));

it.effect("keeps the key secret and hands it only to what uses the model", () =>
  Effect.gen(function* () {
    const { mutation, access } = yield* startedWith("/one/pi", undefined);
    expect(mutation).toMatchObject({
      operation: "upsert",
      instance: {
        config: { binaryPath: "/one/pi" },
        environment: [
          { name: "PI_CODING_AGENT_DIR" },
          { name: "FIHRIYA_KEY_LAB_EXAMPLE", sensitive: true },
        ],
      },
    });
    expect(access).toEqual({
      models: [
        {
          model: "a/b",
          base_url: "https://lab.example/v1",
          api_key_env: "FIHRIYA_KEY_LAB_EXAMPLE",
        },
      ],
      env: { FIHRIYA_KEY_LAB_EXAMPLE: "secret-token" },
    });
  }),
);

it.effect("follows the app's own Pi when the app was moved", () =>
  Effect.gen(function* () {
    // No models are left in this new home, so the entry of the old place goes away.
    const { mutation } = yield* startedWith("/Applications/pi", "/Volumes/pi");
    expect(mutation).toMatchObject({ operation: "remove" });
  }),
);
