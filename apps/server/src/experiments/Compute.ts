// The places an experiment can run on, and how each one is started.
import {
  type ComputeConnectInput,
  type ComputeId,
  type ComputeTarget,
} from "@fihriya/contracts/experiment";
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

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { rawAsset } from "../rawAsset.ts";
import { toJson } from "./experimentFiles.ts";

const remoteProgram = rawAsset("experiments/remote.raw.py");

const Machine = Schema.Struct({
  name: Schema.String,
  host: Schema.String,
  setup: Schema.String,
  slurm: Schema.NullOr(Schema.String),
});
const MachinesJson = Schema.fromJsonString(Schema.Struct({ machines: Schema.Array(Machine) }));
const KeysJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));
const decodeKeys = Schema.decodeEffect(KeysJson);
const decodeMachines = Schema.decodeEffect(MachinesJson);
const encodeKeys = Schema.encodeEffect(KeysJson);
const encodeMachines = Schema.encodeEffect(MachinesJson);

/** Services with an account of their own. The library is pinned, since it runs with the key. */
const SERVICES = {
  modal: {
    name: "Modal",
    library: "modal==1.7.1",
    detail: "Cloud machines with GPUs, paid by the second",
    gpus: ["T4", "L4", "A10", "A100", "L40S", "H100", "H200", "B200", "H100:2"],
  },
  daytona: {
    name: "Daytona",
    library: "daytona==2.20.0",
    detail: "Cloud sandboxes, some with GPUs",
    gpus: ["h100", "rtx-pro-6000", "gb10"],
  },
  "hf-jobs": {
    name: "Hugging Face Jobs",
    library: "huggingface_hub==2.8.0",
    detail: "Jobs beside the models and datasets, paid from your Hugging Face credits",
    gpus: ["t4-small", "a10g-small", "a10g-large", "l4x1", "a100-large", "h200"],
  },
  boat: {
    name: "boat.dev",
    library: null,
    detail: "Low-cost Linux machines without a GPU",
    gpus: [],
  },
} as const;
type Service = keyof typeof SERVICES;
const isService = (id: string): id is Service => Object.hasOwn(SERVICES, id);

const failWith = (message: string) =>
  Effect.mapError(
    (cause: { readonly message: string }) =>
      new ResearchError({ message: `${message} ${cause.message}` }),
  );

export interface ComputeJob {
  readonly compute: ComputeId;
  /** A name for this run that no other run has. */
  readonly name: string;
  readonly dir: string;
  readonly results: string;
  readonly command: string;
  readonly gpu: string | null;
  readonly image: string | null;
  readonly minutes: number;
  readonly env: Readonly<Record<string, string>>;
}

export interface ComputeLaunch {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env: Readonly<Record<string, string>>;
}

export class Compute extends Context.Service<
  Compute,
  {
    readonly list: Effect.Effect<ReadonlyArray<ComputeTarget>, ResearchError>;
    readonly connect: (input: ComputeConnectInput) => Effect.Effect<void, ResearchError>;
    readonly disconnect: (id: ComputeId) => Effect.Effect<void, ResearchError>;
    /** The program on this computer that carries the run through, wherever the run itself is. */
    readonly launch: (job: ComputeJob) => Effect.Effect<ComputeLaunch, ResearchError>;
  }
>()("fihriya/experiments/Compute") {}

/** What a program needs to work, without the app's own variables, which can hold keys. */
const PASSED_ON = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR"] as const;

const make = Effect.gen(function* () {
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const processes = yield* ProcessRunner.ProcessRunner;
  const home = yield* HostProcess.HomeDirectory;
  const environment = yield* HostProcess.Environment;
  const oneAtATime = yield* Semaphore.make(1);
  const storage = Context.make(FileSystem.FileSystem, fileSystem).pipe(
    Context.add(Path.Path, path),
  );
  const file = path.join(stateDir, "compute.json");
  const secretName = (service: Service) => `fihriya-compute-${service}`;
  // The installed app brings its own.
  const uv = environment.FIHRIYA_UV ?? "uv";

  const machines = Effect.gen(function* () {
    if (!(yield* fileSystem.exists(file))) return [];
    const text = yield* fileSystem.readFileString(file);
    return (yield* decodeMachines(text)).machines;
  }).pipe(failWith("Could not read the connected machines."));
  const saveMachines = Effect.fnUntraced(function* (next: ReadonlyArray<typeof Machine.Type>) {
    const contents = `${yield* encodeMachines({ machines: next })}\n`;
    yield* writeFileStringAtomically({ filePath: file, contents }).pipe(Effect.provide(storage));
  }, failWith("Could not save the machine."));

  const readKeys = (service: Service) =>
    secrets.get(secretName(service)).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(null),
          onSome: (bytes) => decodeKeys(new TextDecoder().decode(bytes)),
        }),
      ),
      failWith("Could not read the saved key."),
    );

  const works = (command: string, args: ReadonlyArray<string>) =>
    processes.run({ command, args, timeout: "10 seconds" }).pipe(
      Effect.map((result) => result.code === 0),
      Effect.orElseSucceed(() => false),
    );

  /** `modal setup` leaves an account on this computer, which works as well as a key here. */
  const modalAccount = fileSystem
    .exists(path.join(home, ".modal.toml"))
    .pipe(Effect.orElseSucceed(() => false));

  return Compute.of({
    list: Effect.gen(function* () {
      const [hasUv, hasDocker] = yield* Effect.all(
        [works(uv, ["--version"]), works("docker", ["info", "--format", "{{.ID}}"])],
        { concurrency: 2 },
      );
      const missingUv = "Needs uv, a free tool: https://docs.astral.sh/uv";
      const services = yield* Effect.forEach(
        Object.keys(SERVICES).filter(isService),
        Effect.fnUntraced(function* (id): Effect.fn.Return<ComputeTarget, ResearchError> {
          const { name, detail, gpus } = SERVICES[id];
          const connected = (yield* readKeys(id)) !== null;
          const usable = connected || (id === "modal" && (yield* modalAccount));
          return {
            id,
            name,
            connected,
            ready: usable && hasUv,
            detail: usable && !hasUv ? missingUv : detail,
            gpus,
            paid: true,
          };
        }),
      );
      return [
        {
          id: "local",
          name: "This computer",
          ready: true,
          connected: false,
          detail: hasUv
            ? "Runs here, with your files and your internet connection"
            : "Runs here. Python experiments also need uv: https://docs.astral.sh/uv",
          gpus: [],
          paid: false,
        },
        {
          id: "docker",
          name: "Docker",
          ready: hasDocker,
          connected: false,
          detail: hasDocker
            ? "Runs here in a container that only sees the experiment's folder"
            : "Needs Docker, installed and running",
          gpus: ["all"],
          paid: false,
        },
        ...services,
        ...(yield* machines).map(({ name, host, slurm }) => ({
          id: `ssh:${name}`,
          name,
          ready: hasUv,
          connected: true,
          detail: hasUv ? (slurm === null ? host : `${host}, through Slurm`) : missingUv,
          gpus: slurm === null ? [] : ["1", "a100:1"],
          paid: false,
        })),
      ];
    }).pipe(Effect.withSpan("Compute.list")),

    connect: Effect.fn("Compute.connect")(function* (input) {
      if (input.kind === "ssh") {
        const { kind: _kind, ...machine } = input;
        const others = (yield* machines).filter(({ name }) => name !== machine.name);
        return yield* saveMachines([...others, machine]);
      }
      const { kind, ...keys } = input;
      yield* encodeKeys(keys).pipe(
        Effect.flatMap((text) => secrets.set(secretName(kind), new TextEncoder().encode(text))),
        failWith("Could not save the key."),
      );
    }, oneAtATime.withPermits(1)),

    disconnect: Effect.fn("Compute.disconnect")(function* (id) {
      if (isService(id)) {
        return yield* secrets.remove(secretName(id)).pipe(failWith("Could not remove the key."));
      }
      yield* saveMachines((yield* machines).filter(({ name }) => `ssh:${name}` !== id));
    }, oneAtATime.withPermits(1)),

    launch: Effect.fn("Compute.launch")(function* (job) {
      const base: Record<string, string> = { PYTHONUNBUFFERED: "1" };
      for (const name of PASSED_ON) {
        const value = environment[name];
        if (value !== undefined) base[name] = value;
      }
      if (path.isAbsolute(uv)) base.PATH = `${path.dirname(uv)}:${base.PATH ?? ""}`;
      if (job.compute === "local") {
        return {
          command: "sh",
          args: ["-c", job.command],
          env: { ...base, ...job.env, RESULTS_DIR: job.results },
        };
      }
      if (job.compute === "docker") {
        const results = `/work/${path.relative(job.dir, job.results)}`;
        return {
          command: "docker",
          args: [
            "run",
            "--rm",
            "--init",
            `--name=${job.name}`,
            `--volume=${job.dir}:/work`,
            "--workdir=/work",
            `--env=RESULTS_DIR=${results}`,
            // By name only: Docker reads the values from its own environment.
            ...Object.keys(job.env).map((name) => `--env=${name}`),
            ...(job.gpu === null ? [] : [`--gpus=${job.gpu}`]),
            job.image ?? "ghcr.io/astral-sh/uv:python3.12-bookworm",
            "sh",
            "-c",
            job.command,
          ],
          env: { ...base, ...job.env },
        };
      }
      const machine = (yield* machines).find(({ name }) => `ssh:${name}` === job.compute);
      const service = isService(job.compute) ? job.compute : undefined;
      const place = service ?? (machine === undefined ? undefined : "ssh");
      const keys = service === undefined ? null : yield* readKeys(service);
      if (
        place === undefined ||
        (service !== undefined && keys === null && !(service === "modal" && (yield* modalAccount)))
      ) {
        return yield* new ResearchError({ message: `${job.compute} is not connected.` });
      }
      if (service !== undefined && job.gpu !== null && SERVICES[service].gpus.length === 0) {
        return yield* new ResearchError({ message: `${SERVICES[service].name} has no GPUs.` });
      }
      const program = path.join(stateDir, "experiment-remote.py");
      yield* writeFileStringAtomically({ filePath: program, contents: remoteProgram }).pipe(
        Effect.provide(storage),
        failWith("Could not prepare the run."),
      );
      const library = service === undefined ? null : SERVICES[service].library;
      return {
        command: uv,
        args: [
          "run",
          "--quiet",
          "--no-project",
          "--python=3.12",
          ...(library === null ? [] : [`--with=${library}`]),
          "python",
          "-I",
          "-u",
          program,
        ],
        env: {
          ...base,
          ...(service === "modal" && keys !== null
            ? { MODAL_TOKEN_ID: keys.tokenId ?? "", MODAL_TOKEN_SECRET: keys.tokenSecret ?? "" }
            : {}),
          FIHRIYA_JOB: toJson({
            ...job,
            place,
            settings: machine ?? {},
            secrets: keys ?? {},
          }),
        },
      };
    }),
  });
});

export const layer = Layer.effect(Compute, make).pipe(Layer.provide(ProcessRunner.layer));
