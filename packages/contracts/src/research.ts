import * as Schema from "effect/Schema";

import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ChatAttachmentId, PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "./chatAttachment.ts";
import { ModelSelection } from "./modelSelection.ts";
import { SourceControlRepositoryVisibility } from "./sourceControl.ts";

/** The three agents of a paper: who writes, who checks independently, and who finds the sources. */
export const RESEARCH_ROLES = ["author", "reviewer", "librarian"] as const;
export type ResearchRole = (typeof RESEARCH_ROLES)[number];

export const ResearchTeam = Schema.Struct({
  author: ModelSelection,
  reviewer: ModelSelection,
  librarian: ModelSelection,
});
export type ResearchTeam = typeof ResearchTeam.Type;

const PaperTitle = TrimmedNonEmptyString.check(Schema.isMaxLength(200));
const PaperQuestion = TrimmedNonEmptyString.check(Schema.isMaxLength(2_000));

/** What `fihriya.json` in a paper's folder holds. */
export const ResearchPaper = Schema.Struct({
  version: Schema.Literal(1),
  title: PaperTitle,
  question: PaperQuestion,
  team: ResearchTeam,
  /** The researcher's finished paper, when the team is there to review it: paths in its folder. */
  underReview: Schema.optional(Schema.Array(Schema.String)),
});
export type ResearchPaper = typeof ResearchPaper.Type;

export const ResearchPaperListing = Schema.Struct({
  projectId: ProjectId,
  workspaceRoot: Schema.String,
  paper: ResearchPaper,
});
export type ResearchPaperListing = typeof ResearchPaperListing.Type;

export const ResearchListInput = Schema.Struct({});
export const ResearchListResult = Schema.Struct({ papers: Schema.Array(ResearchPaperListing) });

/** A file sent through the attachment upload, before it belongs to a paper. */
export const ResearchUpload = Schema.Struct({
  attachmentId: ChatAttachmentId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
});
export type ResearchUpload = typeof ResearchUpload.Type;
const ResearchUploads = Schema.Array(ResearchUpload).check(
  Schema.isMaxLength(PROVIDER_SEND_TURN_MAX_ATTACHMENTS),
);

export const ResearchCreateInput = Schema.Struct({
  title: PaperTitle,
  question: PaperQuestion,
  team: ResearchTeam,
  /** Also make a private GitHub repository for it. */
  publish: Schema.Boolean,
  /** Sources the researcher already has. */
  references: Schema.optional(ResearchUploads),
  /** A finished paper to review, instead of one to write. */
  underReview: Schema.optional(ResearchUploads),
});
export type ResearchCreateInput = typeof ResearchCreateInput.Type;

export const ResearchCreateResult = Schema.Struct({
  projectId: ProjectId,
  workspaceRoot: Schema.String,
  repositoryUrl: Schema.NullOr(Schema.String),
  /** What did not work, such as the GitHub repository. The paper exists either way. */
  warning: Schema.NullOr(Schema.String),
});
export type ResearchCreateResult = typeof ResearchCreateResult.Type;

export const ResearchSetTeamInput = Schema.Struct({ projectId: ProjectId, team: ResearchTeam });

/** A paper's GitHub repository. Both are null while the paper is only on this computer. */
export const ResearchRepository = Schema.Struct({
  url: Schema.NullOr(Schema.String),
  /** Also null when GitHub could not be asked. */
  visibility: Schema.NullOr(SourceControlRepositoryVisibility),
});
export type ResearchRepository = typeof ResearchRepository.Type;
export const ResearchRepositoryInput = Schema.Struct({ projectId: ProjectId });
export const ResearchSetVisibilityInput = Schema.Struct({
  projectId: ProjectId,
  visibility: SourceControlRepositoryVisibility,
});

/** Each attempt is its own sign-in, with its own code. */
export const ResearchGitHubSignInInput = Schema.Struct({ attempt: Schema.Number });
export const ResearchGitHubSignIn = Schema.Union([
  Schema.Struct({ status: Schema.Literal("code"), code: Schema.String }),
  Schema.Struct({ status: Schema.Literal("connected") }),
  Schema.Struct({ status: Schema.Literal("failed"), detail: Schema.String }),
]);
export type ResearchGitHubSignIn = typeof ResearchGitHubSignIn.Type;

export const ResearchVersionInput = Schema.Struct({
  projectId: ProjectId,
  commit: Schema.String.check(Schema.isPattern(/^[0-9a-f]{7,64}$/)),
});
/** The manuscript as it was in one version. */
export const ResearchVersionResult = Schema.Struct({ contents: Schema.String });

/** A saved version of the paper, newest first in its history. */
export const ResearchVersion = Schema.Struct({
  commit: Schema.String,
  subject: Schema.String,
  at: Schema.String,
  /** Whether it changed the manuscript. */
  manuscript: Schema.Boolean,
});
export type ResearchVersion = typeof ResearchVersion.Type;
export const ResearchHistoryResult = Schema.Struct({ versions: Schema.Array(ResearchVersion) });

/** Saves what the researcher edited as a version of its own. */
export const ResearchSaveEditsInput = Schema.Struct({
  projectId: ProjectId,
  file: TrimmedNonEmptyString.check(Schema.isMaxLength(1_000)),
});

export const ResearchExportFormat = Schema.Literals(["docx", "pdf"]);
export type ResearchExportFormat = typeof ResearchExportFormat.Type;
export const ResearchExportInput = Schema.Struct({
  projectId: ProjectId,
  format: ResearchExportFormat,
  /** The manuscript as it is on the screen, which may be a moment ahead of the file. */
  contents: Schema.String.check(Schema.isMaxLength(5_000_000)),
});
export type ResearchExportInput = typeof ResearchExportInput.Type;
export const ResearchExportResult = Schema.Struct({ data: Schema.Uint8ArrayFromBase64 });

/** A box on a PDF page: left, top, width and height as fractions of the page. */
export const ResearchRemarkBox = Schema.Tuple([
  Schema.Number,
  Schema.Number,
  Schema.Number,
  Schema.Number,
]);
/** What the researcher marked in a document of the paper, and what they said about it. */
export const ResearchRemark = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  file: TrimmedNonEmptyString.check(Schema.isMaxLength(1_000)),
  /** Counted from 1, for a PDF. */
  page: Schema.NullOr(Schema.Int),
  quote: Schema.String.check(Schema.isMaxLength(8_000)),
  /** Empty for a plain highlight. */
  note: Schema.String.check(Schema.isMaxLength(8_000)),
  boxes: Schema.Array(ResearchRemarkBox),
  createdAt: Schema.String,
  resolved: Schema.Boolean,
});
export type ResearchRemark = typeof ResearchRemark.Type;
export const ResearchRemarks = Schema.Struct({ remarks: Schema.Array(ResearchRemark) });
export const ResearchPutRemarkInput = Schema.Struct({
  projectId: ProjectId,
  remark: ResearchRemark,
});
export const ResearchDeleteRemarkInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.String,
});

/** What one role should do, when the round is not for the whole team. */
export const ResearchTasks = Schema.Struct({
  author: Schema.optional(TrimmedNonEmptyString),
  librarian: Schema.optional(TrimmedNonEmptyString),
  reviewer: Schema.optional(TrimmedNonEmptyString),
});
export type ResearchTasks = typeof ResearchTasks.Type;

/** The tag on every run of a paper's review loop. */
export const researchRunTag = (projectId: ProjectId) => `paper:${projectId}`;

export const ResearchFinding = Schema.Struct({
  severity: Schema.Literals(["major", "minor"]),
  where: Schema.String,
  problem: Schema.String,
  fix: Schema.String,
});
export type ResearchFinding = typeof ResearchFinding.Type;

/** What the reviewer hands back each round. */
export const ResearchReview = Schema.Struct({
  verdict: Schema.Literals(["pass", "revise"]),
  summary: Schema.String,
  findings: Schema.Array(ResearchFinding),
});
export type ResearchReview = typeof ResearchReview.Type;

export class ResearchError extends Schema.TaggedError<ResearchError>()("ResearchError", {
  message: Schema.String,
}) {}
