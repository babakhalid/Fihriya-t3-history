// Models a researcher connects: Hugging Face, a model server on this computer, or any address that
// speaks OpenAI's protocol. Pi runs them, in a profile of its own, so they get the same tools as the
// other agents and the researcher's own Pi settings stay as they are.
import {
  type FoundModel,
  type ModelConnectInput,
  ModelConnection,
  ModelConnectionsResult,
  type ModelSource,
} from "@fihriya/contracts/experiment";
import { ProviderDriverKind, ProviderInstanceId } from "@fihriya/contracts/providerInstance";
import { ResearchError } from "@fihriya/contracts/research";
import { writeFileStringAtomically } from "@fihriya/shared/atomicWrite";
import * as HostProcess from "@fihriya/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { rawAsset } from "../rawAsset.ts";
import * as ServerSettings from "../serverSettings.ts";
import { connectionId, keyVariable, parseModels, piModels } from "./modelFiles.ts";

const lmStudioRoom = rawAsset("experiments/lmStudioRoom.raw.js");
const INSTANCE = ProviderInstanceId.make("connectedModels");
const KEYS = "fihriya-model-keys";
const FileJson = Schema.fromJsonString(ModelConnectionsResult);
const KeysJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));
const decodeFile = Schema.decodeEffect(FileJson);
const decodeKeys = Schema.decodeEffect(KeysJson);
const encodeFile = Schema.encodeEffect(FileJson);
const encodeKeys = Schema.encodeEffect(KeysJson);

const failWith = (message: string) =>
  Effect.mapError(
    (cause: { readonly message: string }) =>
      new ResearchError({ message: `${message} ${cause.message}` }),
  );

export interface ModelAccess {
  readonly model: string;
  readonly base_url: string;
  /** The variable that holds the key, or null when it needs none. */
  readonly api_key_env: string | null;
}

export class ModelConnections extends Context.Service<
  ModelConnections,
  {
    readonly list: Effect.Effect<ReadonlyArray<ModelConnection>, ResearchError>;
    /** Asks an address which models it has. Nothing is saved. */
    readonly find: (input: {
      readonly source: ModelSource;
      readonly baseUrl: string;
      readonly apiKey?: string | undefined;
    }) => Effect.Effect<ReadonlyArray<FoundModel>, ResearchError>;
    /** Saves a connection, or changes the one with the same address. */
    readonly connect: (input: ModelConnectInput) => Effect.Effect<void, ResearchError>;
    readonly disconnect: (id: string) => Effect.Effect<void, ResearchError>;
    /** How an experiment reaches these models, and the keys for that. */
    readonly access: (models: ReadonlyArray<string>) => Effect.Effect<
      {
        readonly models: ReadonlyArray<ModelAccess>;
        readonly env: Readonly<Record<string, string>>;
      },
      ResearchError
    >;
  }
>()("fihriya/experiments/ModelConnections") {}

const make = Effect.gen(function* () {
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const http = yield* HttpClient.HttpClient;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const settings = yield* ServerSettings.ServerSettingsService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const environment = yield* HostProcess.Environment;
  // The installed app brings its own.
  const pi = environment.FIHRIYA_PI ?? "pi";
  const oneAtATime = yield* Semaphore.make(1);
  const storage = Context.make(FileSystem.FileSystem, fileSystem).pipe(
    Context.add(Path.Path, path),
  );

  const folder = path.join(stateDir, "connected-models");
  const file = path.join(folder, "connections.json");
  const profile = path.join(folder, "pi");

  const list = Effect.gen(function* () {
    if (!(yield* fileSystem.exists(file))) return [];
    const text = yield* fileSystem.readFileString(file);
    return (yield* decodeFile(text)).connections;
  }).pipe(failWith("Could not read the connected models."));

  const readKeys = secrets.get(KEYS).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed({} as Readonly<Record<string, string>>),
        onSome: (bytes) => decodeKeys(new TextDecoder().decode(bytes)),
      }),
    ),
    failWith("Could not read the saved keys."),
  );

  const save = Effect.fnUntraced(function* (
    connections: ReadonlyArray<ModelConnection>,
    keys: Readonly<Record<string, string>>,
  ) {
    const write = (filePath: string, contents: string) =>
      writeFileStringAtomically({ filePath, contents }).pipe(Effect.provide(storage));
    yield* secrets.set(KEYS, new TextEncoder().encode(yield* encodeKeys(keys)));
    yield* write(file, `${yield* encodeFile({ connections })}\n`);
    yield* write(path.join(profile, "models.json"), piModels(connections, keys));
    yield* write(path.join(profile, "extensions", "lm-studio-room.js"), lmStudioRoom);
    if (connections.length === 0) {
      yield* settings.updateProviderInstance({ operation: "remove", instanceId: INSTANCE });
      return;
    }
    yield* settings.updateProviderInstance({
      operation: "upsert",
      instanceId: INSTANCE,
      instance: {
        driver: ProviderDriverKind.make("pi"),
        displayName: "Connected models",
        enabled: true,
        environment: [
          { name: "PI_CODING_AGENT_DIR", value: profile, sensitive: false },
          ...Object.entries(keys).map(([id, value]) => ({
            name: keyVariable(id),
            value,
            sensitive: true,
          })),
        ],
        config: { enabled: true, binaryPath: pi },
      },
    });
    // A change of the list alone changes no setting, so the models are read again here. Pi takes a
    // few seconds to start, and the pickers follow by themselves.
    yield* providers.refreshInstance(INSTANCE).pipe(Effect.forkDetach);
  });

  const ask = (request: HttpClientRequest.HttpClientRequest, key: string | undefined) =>
    http.execute(key === undefined ? request : HttpClientRequest.bearerToken(request, key)).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.timeout("15 seconds"),
    );

  // The app may have been moved or updated since the models were connected, and its Pi with it.
  yield* Effect.gen(function* () {
    yield* settings.ready;
    const config = (yield* settings.getSettings).providerInstances[INSTANCE]?.config;
    const saved = (config as { readonly binaryPath?: unknown } | undefined)?.binaryPath;
    if (saved !== undefined && saved !== pi) yield* save(yield* list, yield* readKeys);
  }).pipe(
    Effect.catch((error) => Effect.logWarning(`Connected models: ${error.message}`)),
    Effect.forkScoped,
  );

  return ModelConnections.of({
    list,

    find: Effect.fn("ModelConnections.find")(function* ({ source, baseUrl, apiKey }) {
      const address = baseUrl.replace(/\/+$/, "");
      const key = apiKey ?? (yield* readKeys)[connectionId(source, address)];
      // LM Studio's own list also says which models use tools and how much they can read.
      const url =
        source === "lmstudio"
          ? `${address.replace(/\/v1$/, "")}/api/v0/models`
          : `${address}/models`;
      const answer = yield* ask(HttpClientRequest.get(url), key).pipe(
        Effect.mapError(
          (error) =>
            new ResearchError({
              message: `${url} did not answer with its models. Is it running, and is the key right? ${error.message}`,
            }),
        ),
      );
      const found = parseModels(source, answer);
      if (source !== "ollama") return found;
      return yield* Effect.forEach(
        found,
        (model) =>
          HttpClientRequest.post(`${address.replace(/\/v1$/, "")}/api/show`).pipe(
            HttpClientRequest.bodyJson({ model: model.id }),
            Effect.flatMap((request) => ask(request, key)),
            Effect.map((shown) => {
              const { capabilities } = shown as { readonly capabilities?: unknown };
              return Array.isArray(capabilities)
                ? { ...model, tools: capabilities.includes("tools") }
                : model;
            }),
            Effect.orElseSucceed(() => model),
          ),
        { concurrency: 4 },
      );
    }),

    connect: Effect.fn("ModelConnections.connect")(
      function* ({ apiKey, ...input }) {
        const baseUrl = input.baseUrl.replace(/\/+$/, "");
        const id = connectionId(input.source, baseUrl);
        const connection: ModelConnection = { ...input, baseUrl, id };
        const keys = yield* readKeys;
        const others = (yield* list).filter((known) => known.id !== id);
        yield* save(
          [...others, connection],
          apiKey === undefined ? keys : { ...keys, [id]: apiKey },
        );
      },
      failWith("The models were not connected."),
      oneAtATime.withPermits(1),
    ),

    disconnect: Effect.fn("ModelConnections.disconnect")(
      function* (id) {
        const { [id]: _removed, ...keys } = yield* readKeys;
        yield* save(
          (yield* list).filter((known) => known.id !== id),
          keys,
        );
      },
      failWith("The models were not disconnected."),
      oneAtATime.withPermits(1),
    ),

    access: Effect.fn("ModelConnections.access")(function* (wanted) {
      const connections = yield* list;
      const keys = yield* readKeys;
      const env: Record<string, string> = {};
      const models: Array<ModelAccess> = [];
      for (const name of wanted) {
        const connection = connections.find(({ id }) => name.startsWith(`${id}/`));
        const model = connection?.models.find(({ id }) => name === `${connection.id}/${id}`);
        if (connection === undefined || model === undefined) {
          return yield* new ResearchError({
            message: `${name} is not a connected model. Connected: ${connections.flatMap(({ id, models }) => models.map((each) => `${id}/${each.id}`)).join(", ") || "none"}.`,
          });
        }
        const key = keys[connection.id];
        if (key !== undefined) env[keyVariable(connection.id)] = key;
        models.push({
          model: model.id,
          base_url: connection.baseUrl,
          api_key_env: key === undefined ? null : keyVariable(connection.id),
        });
      }
      return { models, env };
    }),
  });
});

export const layer = Layer.effect(ModelConnections, make);
