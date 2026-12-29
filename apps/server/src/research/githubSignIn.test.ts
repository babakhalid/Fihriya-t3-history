import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import { githubSignIn } from "./githubSignIn.ts";

const signInWith = Effect.fnUntraced(function* (script: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const bin = yield* fileSystem.makeTempDirectoryScoped({ prefix: "fihriya-gh-" });
  yield* fileSystem.writeFileString(path.join(bin, "gh"), `#!/bin/sh\n${script}\n`, {
    mode: 0o755,
  });
  return yield* githubSignIn(bin, path.join(bin, "gh")).pipe(Stream.runCollect);
});

it.live("shows GitHub's code, then that the account is connected", () =>
  signInWith('echo "! First copy your one-time code: AB12-CD34" >&2; exit 0').pipe(
    Effect.map((events) =>
      assert.deepStrictEqual(
        [...events],
        [{ status: "code", code: "AB12-CD34" }, { status: "connected" }],
      ),
    ),
    Effect.provide(NodeServices.layer),
    Effect.scoped,
  ),
);

it.live("says why GitHub refused", () =>
  signInWith('echo "the code expired" >&2; exit 1').pipe(
    Effect.map((events) =>
      assert.deepStrictEqual([...events], [{ status: "failed", detail: "the code expired" }]),
    ),
    Effect.provide(NodeServices.layer),
    Effect.scoped,
  ),
);
