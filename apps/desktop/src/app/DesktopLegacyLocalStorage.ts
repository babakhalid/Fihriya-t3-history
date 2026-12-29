import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";

import { readChromiumLocalStorage } from "./chromiumLocalStorage.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";

/** Reads what this profile saved before the app was renamed, without opening it in Chromium. */
export class DesktopLegacyLocalStorage extends Context.Service<
  DesktopLegacyLocalStorage,
  {
    readonly load: (userDataPath: string) => Effect.Effect<void>;
    readonly take: Effect.Effect<Option.Option<Readonly<Record<string, string>>>>;
    readonly complete: Effect.Effect<void>;
  }
>()("@fihriya/desktop/app/DesktopLegacyLocalStorage") {}

const MARKER_FILE_NAME = "renamed-local-storage-imported";

/** The app's own name and links in what it saved before it was renamed. */
const renamed = (text: string) =>
  text
    .replaceAll("t3code", "fihriya")
    .replaceAll("t3-thread://", "fihriya-thread://")
    .replaceAll("t3-context://", "fihriya-context://")
    .replaceAll("t3-citation://", "fihriya-citation://")
    .replace(/^t3(?=[.:])/, "fihriya");

const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const items = yield* Ref.make(Option.none<Readonly<Record<string, string>>>());
  const markerPath = yield* Ref.make(Option.none<string>());

  const writeMarker = Effect.gen(function* () {
    const marker = yield* Ref.get(markerPath);
    if (Option.isNone(marker)) return;
    yield* fs
      .writeFileString(marker.value, "")
      .pipe(
        Effect.catch((error) =>
          Effect.logWarning("Could not record the earlier Local Storage import", error),
        ),
      );
  });

  const load = Effect.fn("desktop.legacyLocalStorage.load")(function* (userDataPath: string) {
    const marker = path.join(userDataPath, MARKER_FILE_NAME);
    if (yield* fs.exists(marker).pipe(Effect.orElseSucceed(() => true))) return;
    yield* Ref.set(markerPath, Option.some(marker));
    const directory = path.join(userDataPath, "Local Storage", "leveldb");
    const isNew = yield* fs.exists(directory).pipe(
      Effect.map((exists) => !exists),
      Effect.orElseSucceed(() => true),
    );
    if (isNew) return yield* writeMarker;
    const origin = environment.isDevelopment ? "t3code-dev://app" : "t3code://app";
    const read = yield* readChromiumLocalStorage(directory, origin).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.tapError((error) =>
        Effect.logWarning("Could not read earlier Local Storage; will retry next launch", error),
      ),
      Effect.option,
    );
    if (Option.isNone(read)) return;
    yield* Effect.logInfo("earlier Local Storage ready to import", {
      directory,
      keys: read.value.size,
    });
    yield* Ref.set(
      items,
      Option.some(
        Object.fromEntries([...read.value].map(([key, value]) => [renamed(key), renamed(value)])),
      ),
    );
  });

  return DesktopLegacyLocalStorage.of({
    load,
    take: Ref.getAndSet(items, Option.none()),
    complete: writeMarker,
  });
});

export const layer = Layer.effect(DesktopLegacyLocalStorage, make);
