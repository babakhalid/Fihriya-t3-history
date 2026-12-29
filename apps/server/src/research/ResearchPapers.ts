// Papers as projects: each has its own folder, history, team and private repository.
import * as NodeOS from "node:os";

import type { ProjectId } from "@fihriya/contracts/baseSchemas";
import {
  type ResearchCreateInput,
  type ResearchCreateResult,
  ResearchError,
  type ResearchExportInput,
  type ResearchPaper,
  type ResearchPaperListing,
  type ResearchRemark,
  type ResearchRepository,
  type ResearchTasks,
  type ResearchTeam,
  type ResearchVersion,
  researchRunTag,
} from "@fihriya/contracts/research";
import {
  SourceControlProviderKind,
  type SourceControlRepositoryVisibility,
} from "@fihriya/contracts/sourceControl";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as PreviewBrowser from "../preview/PreviewBrowser.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as SourceControlRepositoryService from "../sourceControl/SourceControlRepositoryService.ts";
import * as Workflows from "../workflows/Workflows.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as PaperRepository from "./PaperRepository.ts";
import { REMARKS_FILE } from "./paperFiles.ts";
import { exportPaper } from "./paperExport.ts";
import { fileUploads, findUploads } from "./paperUploads.ts";
import { REVIEW_LOOP } from "./reviewLoopName.ts";

const GITHUB = SourceControlProviderKind.make("github");
const decodeRepositoryView = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ url: Schema.String, visibility: Schema.String })),
);
const ACTIVE = new Set(["running", "waiting", "paused"]);
const asResearchError = Effect.mapError(
  (error: { readonly message: string }) => new ResearchError({ message: error.message }),
);

export class ResearchPapers extends Context.Service<
  ResearchPapers,
  {
    readonly list: Effect.Effect<ReadonlyArray<ResearchPaperListing>, ResearchError>;
    readonly create: (
      input: ResearchCreateInput,
    ) => Effect.Effect<ResearchCreateResult, ResearchError>;
    readonly setTeam: (input: {
      readonly projectId: ProjectId;
      readonly team: ResearchTeam;
    }) => Effect.Effect<void, ResearchError>;
    /** The manuscript as it was in one version. */
    readonly version: (input: {
      readonly projectId: ProjectId;
      readonly commit: string;
    }) => Effect.Effect<string, ResearchError>;
    readonly history: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<ResearchVersion>, ResearchError>;
    /** Keeps what the researcher wrote in one file as a version of its own. */
    readonly saveEdits: (input: {
      readonly projectId: ProjectId;
      readonly file: string;
    }) => Effect.Effect<void, ResearchError>;
    /** The manuscript as a Word or PDF file, in the look of `paper/layout.json`. */
    readonly export: (input: ResearchExportInput) => Effect.Effect<Uint8Array, ResearchError>;
    readonly remarks: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<ResearchRemark>, ResearchError>;
    /** Adds the remark, or replaces the one with its id. */
    readonly putRemark: (input: {
      readonly projectId: ProjectId;
      readonly remark: ResearchRemark;
    }) => Effect.Effect<void, ResearchError>;
    readonly deleteRemark: (input: {
      readonly projectId: ProjectId;
      readonly id: string;
    }) => Effect.Effect<void, ResearchError>;
    readonly repository: (projectId: ProjectId) => Effect.Effect<ResearchRepository, ResearchError>;
    /** Makes the paper's GitHub repository, always private. */
    readonly publish: (projectId: ProjectId) => Effect.Effect<ResearchRepository, ResearchError>;
    readonly setVisibility: (input: {
      readonly projectId: ProjectId;
      readonly visibility: SourceControlRepositoryVisibility;
    }) => Effect.Effect<void, ResearchError>;
    /** Starts the review loop, one at a time for a paper. */
    readonly start: (input: {
      readonly projectId: ProjectId;
      readonly request: string;
      /** Only the roles named here work in the first round. Without it, all three do. */
      readonly tasks?: ResearchTasks | undefined;
    }) => Effect.Effect<{ readonly runId: string }, ResearchError>;
  }
>()("fihriya/research/ResearchPapers") {}

export const make = Effect.gen(function* () {
  const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const projects = yield* ProjectService.ProjectService;
  const repositories = yield* SourceControlRepositoryService.SourceControlRepositoryService;
  const workflows = yield* Workflows.Workflows;
  const papers = yield* PaperRepository.PaperRepository;
  const process = yield* VcsProcess.VcsProcess;
  const path = yield* Path.Path;
  const storage = Context.make(FileSystem.FileSystem, yield* FileSystem.FileSystem).pipe(
    Context.add(Path.Path, path),
    Context.add(ServerConfig.ServerConfig, yield* ServerConfig.ServerConfig),
    Context.add(VcsProcess.VcsProcess, process),
    Context.add(PreviewBrowser.PreviewBrowser, yield* PreviewBrowser.PreviewBrowser),
  );

  // In plain sight, since a paper is the researcher's own work and not the app's data.
  const papersRoot = yield* Config.String("FIHRIYA_PAPERS_DIR").pipe(
    Config.withDefault(path.join(NodeOS.homedir(), "Fihriya")),
  );

  const open = Effect.fnUntraced(function* (projectId: ProjectId) {
    const project = yield* projects.getById(projectId).pipe(asResearchError);
    if (Option.isNone(project)) return yield* new ResearchError({ message: "This paper is gone." });
    const cwd = project.value.workspaceRoot;
    const paper = yield* papers.read(cwd);
    if (Option.isNone(paper)) {
      return yield* new ResearchError({ message: "This project is not a Fihriya paper." });
    }
    return { cwd, paper: paper.value };
  });

  const gh = (cwd: string, args: ReadonlyArray<string>) =>
    process
      .run({ operation: "ResearchPapers.gh", command: "gh", args, cwd, timeoutMs: 30_000 })
      .pipe(asResearchError);

  const readRepository = Effect.fnUntraced(function* (cwd: string) {
    const url = yield* papers.remoteUrl(cwd);
    if (url === null) return { url: null, visibility: null };
    const view = yield* gh(cwd, ["repo", "view", url, "--json", "url,visibility"]).pipe(
      Effect.flatMap((result) => decodeRepositoryView(result.stdout)),
      Effect.option,
    );
    if (Option.isNone(view)) return { url, visibility: null };
    return {
      url: view.value.url,
      visibility: view.value.visibility === "PUBLIC" ? ("public" as const) : ("private" as const),
    };
  });

  const publishPrivately = Effect.fnUntraced(function* (cwd: string) {
    yield* papers.useGitHubLogin(cwd);
    const { repository } = yield* repositories
      .publishRepository({
        cwd,
        provider: GITHUB,
        repository: path.basename(cwd),
        visibility: "private",
        protocol: "https",
      })
      .pipe(asResearchError);
    return { url: repository.url, visibility: "private" as const };
  });

  // The remark is on disk already; its version must not keep the researcher waiting for GitHub.
  const keepRemarks = (cwd: string, message: string) =>
    papers.commitFile(cwd, REMARKS_FILE, message).pipe(Effect.ignore, Effect.forkDetach);

  return ResearchPapers.of({
    list: Effect.gen(function* () {
      const { projects: known } = yield* projects.snapshot.pipe(asResearchError);
      const found = yield* Effect.forEach(
        known,
        (project) =>
          papers.read(project.workspaceRoot).pipe(
            Effect.map(
              Option.map((paper): ResearchPaperListing => ({
                projectId: project.id,
                workspaceRoot: project.workspaceRoot,
                paper,
              })),
            ),
          ),
        { concurrency: 8 },
      );
      return found.flatMap(Option.toArray);
    }).pipe(Effect.withSpan("ResearchPapers.list")),

    create: Effect.fn("ResearchPapers.create")(function* (input) {
      const reviewed = input.underReview ?? [];
      // Together, so that two files with the same name do not replace each other.
      const uploads = yield* findUploads([...reviewed, ...(input.references ?? [])]).pipe(
        Effect.provide(storage),
      );
      const files = uploads.map(({ file }) => file);
      const paper: ResearchPaper = {
        version: 1,
        title: input.title,
        question: input.question,
        team: input.team,
        ...(reviewed.length > 0 ? { underReview: files.slice(0, reviewed.length) } : {}),
      };
      const project = yield* folders
        .createNamedProject({ name: input.title, parent: papersRoot })
        .pipe(asResearchError);
      const { projectId, workspaceRoot } = project;
      const created = { projectId, workspaceRoot };
      // From here the paper exists, so what fails is a warning and not a second try at creating it.
      const scaffolded = yield* papers
        .scaffold(workspaceRoot, paper, files.slice(reviewed.length))
        .pipe(
          Effect.andThen(fileUploads(workspaceRoot, uploads).pipe(Effect.provide(storage))),
          Effect.result,
        );
      if (scaffolded._tag === "Failure") {
        return { ...created, repositoryUrl: null, warning: scaffolded.failure.message };
      }
      if (!input.publish) return { ...created, repositoryUrl: null, warning: null };
      const published = yield* publishPrivately(workspaceRoot).pipe(Effect.result);
      return published._tag === "Success"
        ? { ...created, repositoryUrl: published.success.url, warning: null }
        : {
            ...created,
            repositoryUrl: null,
            warning: `The paper is on this computer, but its GitHub repository is not ready. ${published.failure.message}`,
          };
    }),

    repository: Effect.fn("ResearchPapers.repository")(function* (projectId) {
      return yield* readRepository((yield* open(projectId)).cwd);
    }),

    publish: Effect.fn("ResearchPapers.publish")(function* (projectId) {
      return yield* publishPrivately((yield* open(projectId)).cwd);
    }),

    setVisibility: Effect.fn("ResearchPapers.setVisibility")(function* ({ projectId, visibility }) {
      const { cwd } = yield* open(projectId);
      const url = yield* papers.remoteUrl(cwd);
      if (url === null) {
        return yield* new ResearchError({ message: "This paper has no GitHub repository yet." });
      }
      yield* gh(cwd, [
        "repo",
        "edit",
        url,
        "--visibility",
        visibility,
        "--accept-visibility-change-consequences",
      ]);
    }),

    setTeam: Effect.fn("ResearchPapers.setTeam")(function* ({ projectId, team }) {
      const { cwd, paper } = yield* open(projectId);
      yield* papers.save(cwd, { ...paper, team });
      yield* papers.commit(cwd, "Change the team");
    }),

    version: Effect.fn("ResearchPapers.version")(function* ({ projectId, commit }) {
      return yield* papers.version((yield* open(projectId)).cwd, commit);
    }),

    history: Effect.fn("ResearchPapers.history")(function* (projectId) {
      return yield* papers.history((yield* open(projectId)).cwd);
    }),

    saveEdits: Effect.fn("ResearchPapers.saveEdits")(function* ({ projectId, file }) {
      const { cwd } = yield* open(projectId);
      yield* papers.commitFile(cwd, file, `The researcher edited ${file}`);
    }),

    export: Effect.fn("ResearchPapers.export")(function* ({ projectId, contents, format }) {
      const { cwd, paper } = yield* open(projectId);
      const title = /^# (.+)$/m.exec(contents)?.[1]?.replaceAll(/[*_`]/g, "").trim() ?? paper.title;
      return yield* exportPaper({ cwd, title, contents, format }).pipe(Effect.provide(storage));
    }),

    remarks: Effect.fn("ResearchPapers.remarks")(function* (projectId) {
      return yield* papers.remarks((yield* open(projectId)).cwd);
    }),

    putRemark: Effect.fn("ResearchPapers.putRemark")(function* ({ projectId, remark }) {
      const { cwd } = yield* open(projectId);
      yield* papers.changeRemarks(cwd, (remarks) =>
        remarks.some(({ id }) => id === remark.id)
          ? remarks.map((kept) => (kept.id === remark.id ? remark : kept))
          : [...remarks, remark],
      );
      yield* keepRemarks(cwd, `The researcher remarked on ${remark.file}`);
    }),

    deleteRemark: Effect.fn("ResearchPapers.deleteRemark")(function* ({ projectId, id }) {
      const { cwd } = yield* open(projectId);
      yield* papers.changeRemarks(cwd, (remarks) => remarks.filter((kept) => kept.id !== id));
      yield* keepRemarks(cwd, "The researcher removed a remark");
    }),

    start: Effect.fn("ResearchPapers.start")(function* ({ projectId, request, tasks }) {
      const { cwd, paper } = yield* open(projectId);
      const runs = yield* workflows.list({ tag: researchRunTag(projectId) }).pipe(asResearchError);
      if (runs.some((run) => ACTIVE.has(run.status))) {
        return yield* new ResearchError({ message: "The team is already working on this paper." });
      }
      // What changed between rounds must not look like the team's work.
      yield* papers.commit(cwd, "Changes between rounds");
      const now = yield* Clock.currentTimeMillis;
      return yield* workflows
        .start(
          REVIEW_LOOP,
          {
            projectId,
            cwd,
            title: paper.title,
            question: paper.question,
            team: paper.team,
            request,
            ...(paper.underReview === undefined ? {} : { underReview: paper.underReview }),
            ...(tasks === undefined ? {} : { tasks }),
          },
          { idempotencyKey: `${projectId}/${now}` },
        )
        .pipe(asResearchError);
    }),
  });
});

export const layer = Layer.effect(ResearchPapers, make).pipe(Layer.provide(PaperRepository.layer));
