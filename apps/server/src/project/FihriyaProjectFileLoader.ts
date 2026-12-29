import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import {
  FIHRIYA_PROJECT_FILE_NAME,
  type FihriyaProjectFile,
} from "@fihriya/contracts/fihriyaProjectFile";
import { FihriyaProjectFileFromJson } from "@fihriya/shared/fihriyaProjectFile";

import { projectFileProbe } from "../workspace/WorkspacePaths.ts";

const decodeFihriyaProjectFileJson = Schema.decodeEffect(FihriyaProjectFileFromJson);

export class FihriyaProjectFileLoadError extends Schema.TaggedError<FihriyaProjectFileLoadError>()(
  "FihriyaProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} ${FIHRIYA_PROJECT_FILE_NAME} at ${this.filePath}.`;
  }
}

export class FihriyaProjectFileLoader extends Context.Service<
  FihriyaProjectFileLoader,
  {
    /**
     * Missing/unreadable/invalid files return none, with warnings for invalid files. Fails only when
     * the read timed out, because then the file may exist and callers must not cache its absence.
     */
    readonly load: (
      workspaceRoot: string,
    ) => Effect.Effect<Option.Option<FihriyaProjectFile>, FihriyaProjectFileLoadError>;
  }
>()("fihriya/project/FihriyaProjectFileLoader") {}

const logFihriyaProjectFileLoadError = (error: FihriyaProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: FihriyaProjectFileLoader["Service"]["load"] = Effect.fn(
    "FihriyaProjectFileLoader.load",
  )(function* (workspaceRoot) {
    const filePath = path.join(workspaceRoot, FIHRIYA_PROJECT_FILE_NAME);
    const raw = yield* projectFileProbe(fileSystem.readFileString(filePath)).pipe(
      Effect.asSome,
      Effect.catchTags({
        PlatformError: (error) => {
          if (error.reason._tag === "NotFound") return Effect.succeed(Option.none<string>());
          const failure = new FihriyaProjectFileLoadError({
            operation: "read",
            workspaceRoot,
            filePath,
            cause: error,
          });
          return error.reason._tag === "TimedOut"
            ? Effect.fail(failure)
            : logFihriyaProjectFileLoadError(failure).pipe(Effect.as(Option.none<string>()));
        },
      }),
    );
    if (Option.isNone(raw)) {
      return Option.none<FihriyaProjectFile>();
    }
    return yield* decodeFihriyaProjectFileJson(raw.value).pipe(
      Effect.asSome,
      Effect.catchTags({
        SchemaError: (error) =>
          logFihriyaProjectFileLoadError(
            new FihriyaProjectFileLoadError({
              operation: "decode",
              workspaceRoot,
              filePath,
              cause: error,
            }),
          ).pipe(Effect.as(Option.none<FihriyaProjectFile>())),
      }),
    );
  });

  return FihriyaProjectFileLoader.of({ load });
});

export const layer = Layer.effect(FihriyaProjectFileLoader, make);
