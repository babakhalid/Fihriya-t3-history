// Signs this computer in to GitHub with the GitHub CLI's device code, so the app never holds a token.
import type { ResearchGitHubSignIn } from "@fihriya/contracts/research";
import { resolveSpawnCommand } from "@fihriya/shared/shell";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const DEVICE_CODE = /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/u;
const LOGIN = [
  "auth",
  "login",
  "--hostname",
  "github.com",
  "--git-protocol",
  "https",
  "--skip-ssh-key",
  "--web",
];

const deviceCodeIn = (line: string) => DEVICE_CODE.exec(line)?.[0];

/** Shows a code, then how the sign-in ended. Ending the stream early stops the sign-in. */
export const githubSignIn = (cwd: string, gh = "gh") =>
  Stream.callback<ResearchGitHubSignIn, never, ChildProcessSpawner.ChildProcessSpawner>(
    Effect.fn("githubSignIn")(function* (queue) {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      let said = "";
      const ended = yield* Effect.gen(function* () {
        const command = yield* resolveSpawnCommand(gh, LOGIN, {});
        // Without a terminal gh prints the code and waits, instead of asking questions.
        const child = yield* spawner.spawn(
          ChildProcess.make(command.command, command.args, {
            cwd,
            shell: command.shell,
            stdin: "ignore",
            extendEnv: true,
            forceKillAfter: "3 seconds",
          }),
        );
        yield* Effect.all(
          [
            Stream.runDrain(child.stdout),
            child.stderr.pipe(
              Stream.decodeText(),
              Stream.splitLines,
              Stream.runForEach((line) => {
                const code = deviceCodeIn(line);
                if (code !== undefined) return Queue.offer(queue, { status: "code", code });
                if (line.trim() !== "") said = line.trim();
                return Effect.void;
              }),
            ),
          ],
          { concurrency: "unbounded", discard: true },
        );
        return Number(yield* child.exitCode);
      }).pipe(Effect.option);
      yield* Queue.offer(
        queue,
        ended._tag === "Some" && ended.value === 0
          ? { status: "connected" }
          : { status: "failed", detail: said || "The GitHub CLI did not start." },
      );
      yield* Queue.end(queue);
    }),
  );
