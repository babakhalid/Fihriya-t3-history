// A paper's folder: its files, the record of its rounds, and its Git history.
import {
  ResearchError,
  ResearchPaper,
  type ResearchRemark,
  ResearchRemarks,
  type ResearchReview,
  type ResearchVersion,
} from "@fihriya/contracts/research";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import {
  decisionMarkdown,
  MANUSCRIPT,
  nextRound,
  PAPER_FILE,
  REMARKS_FILE,
  reviewMarkdown,
  roundName,
  starterFiles,
} from "./paperFiles.ts";

const PaperJson = Schema.fromJsonString(ResearchPaper);
const decodePaper = Schema.decodeEffect(PaperJson);
const encodePaper = Schema.encodeEffect(PaperJson);

const RemarksJson = Schema.fromJsonString(ResearchRemarks);
const decodeRemarks = Schema.decodeEffect(RemarksJson);
const encodeRemarks = Schema.encodeEffect(RemarksJson);

// Git refuses two commits at once in a folder, and remarks are read, changed and written back.
const oneAtATime = Semaphore.makeUnsafe(1);

const failWith = (message: string) =>
  Effect.mapError(
    (cause: { readonly message?: string }) =>
      new ResearchError({ message: cause.message ? `${message} ${cause.message}` : message }),
  );

export class PaperRepository extends Context.Service<
  PaperRepository,
  {
    /** The paper in this folder, or none when the folder is not a paper. */
    readonly read: (cwd: string) => Effect.Effect<Option.Option<ResearchPaper>>;
    /** Writes the starter files, which list the researcher's own references, and commits them. */
    readonly scaffold: (
      cwd: string,
      paper: ResearchPaper,
      references?: ReadonlyArray<string>,
    ) => Effect.Effect<void, ResearchError>;
    readonly save: (cwd: string, paper: ResearchPaper) => Effect.Effect<void, ResearchError>;
    /**
     * Commits everything that changed and pushes it when the paper has a remote. A push that fails
     * comes back as `pushError`: the work is safe in the local history.
     */
    readonly commit: (
      cwd: string,
      message: string,
    ) => Effect.Effect<
      { readonly branch: string; readonly pushError: string | null },
      ResearchError
    >;
    /** Lets Git in this folder, and only here, use the GitHub CLI's sign-in. */
    readonly useGitHubLogin: (cwd: string) => Effect.Effect<void, ResearchError>;
    /** Where the paper is pushed, or none when it is only on this computer. */
    readonly remoteUrl: (cwd: string) => Effect.Effect<string | null>;
    /** Commits one file alone, whatever else is being written, and pushes it. */
    readonly commitFile: (
      cwd: string,
      file: string,
      message: string,
    ) => Effect.Effect<void, ResearchError>;
    /** The manuscript as it was in one version, or nothing when it did not exist yet. */
    readonly version: (cwd: string, commit: string) => Effect.Effect<string, ResearchError>;
    readonly history: (cwd: string) => Effect.Effect<ReadonlyArray<ResearchVersion>, ResearchError>;
    readonly remarks: (cwd: string) => Effect.Effect<ReadonlyArray<ResearchRemark>, ResearchError>;
    readonly changeRemarks: (
      cwd: string,
      change: (remarks: ReadonlyArray<ResearchRemark>) => ReadonlyArray<ResearchRemark>,
    ) => Effect.Effect<void, ResearchError>;
    readonly nextRound: (cwd: string) => Effect.Effect<number, ResearchError>;
    readonly recordReview: (
      cwd: string,
      round: number,
      review: ResearchReview,
    ) => Effect.Effect<void, ResearchError>;
    readonly recordDecision: (
      cwd: string,
      round: number,
      choice: string,
      reason: string | undefined,
    ) => Effect.Effect<void, ResearchError>;
  }
>()("fihriya/research/PaperRepository") {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* GitVcsDriver.GitVcsDriver;

  const write = (cwd: string, name: string, text: string) => {
    const file = path.join(cwd, name);
    return fileSystem
      .makeDirectory(path.dirname(file), { recursive: true })
      .pipe(
        Effect.andThen(fileSystem.writeFileString(file, text)),
        failWith(`Could not write ${name}.`),
      );
  };

  const read: PaperRepository["Service"]["read"] = Effect.fn("PaperRepository.read")((cwd) =>
    fileSystem
      .readFileString(path.join(cwd, PAPER_FILE))
      .pipe(Effect.flatMap(decodePaper), Effect.option),
  );

  const save: PaperRepository["Service"]["save"] = Effect.fn("PaperRepository.save")(
    function* (cwd, paper) {
      const json = yield* encodePaper(paper).pipe(failWith("Could not save the paper."));
      yield* write(cwd, PAPER_FILE, `${json}\n`);
    },
  );

  const commit: PaperRepository["Service"]["commit"] = Effect.fn("PaperRepository.commit")(
    function* (cwd, message) {
      const run = (args: ReadonlyArray<string>, allowNonZeroExit = false) =>
        git
          .execute({ operation: "PaperRepository.commit", cwd, args, allowNonZeroExit })
          .pipe(failWith("Could not save the paper's history."));
      yield* run(["add", "--all"]);
      const staged = yield* run(["diff", "--cached", "--quiet"], true);
      if (staged.exitCode !== 0) yield* run(["commit", "--message", message]);
      const branch = (yield* run(["rev-parse", "--abbrev-ref", "HEAD"])).stdout.trim();
      const remotes = (yield* run(["remote"])).stdout.trim();
      const pushError =
        remotes === ""
          ? null
          : yield* git.pushCurrentBranch(cwd, null).pipe(
              Effect.as(null),
              Effect.catch((error) => Effect.succeed(error.message)),
            );
      return { branch, pushError };
    },
    oneAtATime.withPermits(1),
  );

  const scaffold: PaperRepository["Service"]["scaffold"] = Effect.fn("PaperRepository.scaffold")(
    function* (cwd, paper, references) {
      for (const [name, text] of starterFiles(paper, references)) yield* write(cwd, name, text);
      yield* save(cwd, paper);
      yield* commit(cwd, "Start the paper");
    },
  );

  const commitFile: PaperRepository["Service"]["commitFile"] = Effect.fn(
    "PaperRepository.commitFile",
  )(function* (cwd, file, message) {
    const run = (args: ReadonlyArray<string>, allowNonZeroExit = false) =>
      git
        .execute({ operation: "PaperRepository.commitFile", cwd, args, allowNonZeroExit })
        .pipe(failWith("Could not save the paper's history."));
    yield* run(["add", "--", file]);
    const staged = yield* run(["diff", "--cached", "--quiet", "--", file], true);
    if (staged.exitCode === 0) return;
    yield* run(["commit", "--message", message, "--", file]);
    const remotes = (yield* run(["remote"])).stdout.trim();
    // The next commit pushes this one too, so a failed push loses nothing.
    if (remotes !== "") yield* git.pushCurrentBranch(cwd, null).pipe(Effect.ignore);
  }, oneAtATime.withPermits(1));

  const remarks: PaperRepository["Service"]["remarks"] = Effect.fn("PaperRepository.remarks")(
    function* (cwd) {
      const file = path.join(cwd, REMARKS_FILE);
      const failed = failWith(`Could not read ${REMARKS_FILE}.`);
      if (!(yield* fileSystem.exists(file).pipe(failed))) return [];
      const text = yield* fileSystem.readFileString(file).pipe(failed);
      return (yield* decodeRemarks(text).pipe(failed)).remarks;
    },
  );

  return PaperRepository.of({
    commitFile,
    remarks,
    changeRemarks: Effect.fn("PaperRepository.changeRemarks")(function* (cwd, change) {
      const json = yield* encodeRemarks({ remarks: change(yield* remarks(cwd)) }).pipe(
        failWith("Could not save the remark."),
      );
      // One line for each remark, so Git shows which one changed.
      yield* write(cwd, REMARKS_FILE, `${json.replaceAll('},{"id"', '},\n{"id"')}\n`);
    }, oneAtATime.withPermits(1)),
    history: Effect.fn("PaperRepository.history")(function* (cwd) {
      const log = (args: ReadonlyArray<string>) =>
        git
          .execute({
            operation: "PaperRepository.history",
            cwd,
            args: ["log", "--max-count=200", ...args],
          })
          .pipe(
            Effect.map((result) => result.stdout.split("\n").filter(Boolean)),
            failWith("Could not read the paper's history."),
          );
      const manuscript = new Set(yield* log(["--format=%H", "--", MANUSCRIPT]));
      return (yield* log(["--format=%H%x09%cI%x09%s"])).map((line) => {
        const [commit = "", at = "", ...subject] = line.split("\t");
        return { commit, at, subject: subject.join("\t"), manuscript: manuscript.has(commit) };
      });
    }),
    read,
    save,
    commit,
    scaffold,
    useGitHubLogin: Effect.fn("PaperRepository.useGitHubLogin")(function* (cwd) {
      const key = "credential.https://github.com.helper";
      const config = (...args: ReadonlyArray<string>) =>
        git
          .execute({
            operation: "PaperRepository.useGitHubLogin",
            cwd,
            args: ["config", "--local", ...args],
          })
          .pipe(failWith("Could not connect the paper to GitHub."));
      // The empty entry drops other helpers, whose saved password may be an old one.
      yield* config("--replace-all", key, "");
      yield* config("--add", key, "!gh auth git-credential");
    }),
    remoteUrl: Effect.fn("PaperRepository.remoteUrl")((cwd) =>
      git
        .execute({
          operation: "PaperRepository.remoteUrl",
          cwd,
          args: ["remote", "get-url", "origin"],
        })
        .pipe(
          Effect.map((result) => result.stdout.trim() || null),
          Effect.orElseSucceed(() => null),
        ),
    ),
    version: Effect.fn("PaperRepository.version")(function* (cwd, commit) {
      const run = (args: ReadonlyArray<string>) =>
        git
          .execute({ operation: "PaperRepository.version", cwd, args })
          .pipe(failWith("Could not read this version of the paper."));
      const listed = yield* run(["ls-tree", "--name-only", commit, "--", MANUSCRIPT]);
      if (listed.stdout.trim() === "") return "";
      return (yield* run(["show", `${commit}:${MANUSCRIPT}`])).stdout;
    }),
    nextRound: Effect.fn("PaperRepository.nextRound")((cwd) =>
      fileSystem
        .readDirectory(path.join(cwd, "record"))
        .pipe(Effect.map(nextRound), failWith("Could not read the paper's record.")),
    ),
    recordReview: Effect.fn("PaperRepository.recordReview")((cwd, round, review) =>
      write(cwd, `record/${roundName(round)}.md`, reviewMarkdown(round, review)),
    ),
    recordDecision: Effect.fn("PaperRepository.recordDecision")((cwd, round, choice, reason) =>
      fileSystem
        .writeFileString(
          path.join(cwd, "record", `${roundName(round)}.md`),
          decisionMarkdown(choice, reason),
          { flag: "a" },
        )
        .pipe(failWith("Could not record the decision.")),
    ),
  });
});

export const layer = Layer.effect(PaperRepository, make);
