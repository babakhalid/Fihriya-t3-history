// The review loop of a paper as a built-in workflow: the author and the librarian work side by side,
// the reviewer checks a separate copy, the round is recorded, and the researcher decides.
import {
  type ResearchFinding,
  ResearchReview,
  type ResearchRole,
  ResearchTasks,
  ResearchTeam,
  researchRunTag,
} from "@t3tools/contracts/research";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { step, stop, tags, title, workflow } from "../workflows/workflow.ts";
import { agent, type AgentThread, ask } from "../workflows/workflowAgent.ts";
import type { PaperRepository } from "./PaperRepository.ts";
import { openRemarks, reviewNote, roundName } from "./paperFiles.ts";
import { REVIEW_LOOP } from "./reviewLoopName.ts";

const MAX_ROUNDS = 12;
const AGENT_TIME = "3 hours";

const Payload = Schema.Struct({
  projectId: ProjectId,
  cwd: Schema.String,
  title: Schema.String,
  question: Schema.String,
  team: ResearchTeam,
  request: Schema.String,
  tasks: Schema.optional(ResearchTasks),
  underReview: Schema.optional(Schema.Array(Schema.String)),
});

const AuthorReport = Schema.Struct({
  summary: Schema.String,
  /** Sources the paper still needs, one line each, for the librarian. */
  needs: Schema.Array(Schema.String),
});
const LibrarianReport = Schema.Struct({
  summary: Schema.String,
  /** Papers that need the researcher's library access, with their identifiers. */
  unavailable: Schema.Array(Schema.String),
});
const Saved = Schema.Struct({ branch: Schema.String, pushError: Schema.NullOr(Schema.String) });

const context = (paper: typeof Payload.Type, remarks: string) =>
  `Paper: ${paper.title}\n${paper.underReview ? "What the review should answer" : "Research question"}: ${paper.question}\nRead AGENTS.md first and follow its rules.${
    paper.underReview ? `\n\n${reviewNote(paper.underReview, `${paper.cwd}/`)}` : ""
  }${
    remarks
      ? `\n\nOpen remarks of the researcher. Handle the ones that concern your work and say in your summary how:\n${remarks}`
      : ""
  }`;

const listFindings = (findings: ReadonlyArray<ResearchFinding>) =>
  findings
    .map(
      (finding, index) =>
        `${index + 1}. [${finding.severity}] ${finding.where}: ${finding.problem} Fix: ${finding.fix}`,
    )
    .join("\n");

const authorBrief = (
  paper: typeof Payload.Type,
  remarks: string,
  asked: string,
  findings: ReadonlyArray<ResearchFinding>,
) => `You are the author of this paper. You write in paper/, evidence/ and experiments/ only.

${context(paper, remarks)}

${asked ? `Your task: ${asked}\n\n` : ""}${
  findings.length > 0
    ? `The independent reviewer found the following. Fix each one, or say in your summary why it should not change:\n${listFindings(findings)}`
    : "Move the paper forward: if there is no protocol in paper/protocol.md yet, write it first; then draft from the sources in library/."
}

The manuscript is paper/paper.md. The librarian works at the same time and files sources in library/, so read them again before you finish. You may split independent reading across parallel subagents. When the paper needs a result of its own, plan and run it with the experiments tool. Submit a short summary and the sources you still need.`;

const librarianBrief = (
  paper: typeof Payload.Type,
  remarks: string,
  asked: string,
  needs: ReadonlyArray<string>,
) => `You are the librarian of this paper. You find and file its sources, and write in library/ only.

${context(paper, remarks)}

${asked ? `Your task: ${asked}\n\n` : ""}${
  needs.length > 0
    ? `Find these sources:\n${needs.map((need) => `- ${need}`).join("\n")}`
    : "Search for the most relevant published work on the question."
}

Use official channels only: OpenAlex, arXiv, Crossref and publishers' open access pages. Log every search in library/searches.md with its exact query, and every source in library/sources.md. Save openly available papers in library/files/. Never use the researcher's library login, get around a paywall or solve a CAPTCHA: list those papers as unavailable instead. You may run independent searches in parallel subagents.`;

const reviewerBrief = (
  paper: typeof Payload.Type,
  round: number,
  remarks: string,
  asked: string,
) => `You are the independent reviewer of this paper, round ${roundName(round)}. You work in a separate copy: change nothing, your files are thrown away.

${context(paper, remarks)}

${asked ? `The orchestrator asks you to look at this in particular: ${asked}\n\n` : ""}Check paper/ and evidence/ yourself against the sources. The librarian's downloaded files are not in your copy; read them in ${paper.cwd}/library/files/. Earlier reviews are in record/: a finding is resolved only when you have checked the fix. Look for claims without a source, numbers that do not match, overstated conclusions, gaps in the method, and unclear writing. You may check independent claims in parallel subagents. Compare every number that comes from an experiment with that run in experiments/, look for runs the paper leaves out, and repeat an approved one with the experiments tool when a result matters.

Submit "pass" only when no major finding is left. For each finding give where it is, the problem and the fix.`;

/** The author and the librarian go on in their own thread every round, so they remember their work. */
const member = (
  paper: typeof Payload.Type,
  role: "author" | "librarian",
  thread: AgentThread | undefined,
) =>
  thread === undefined
    ? ({
        title: role === "author" ? "Author" : "Librarian",
        model: paper.team[role],
        project: paper.projectId,
        workspace: { type: "root" },
        runtimeMode: "auto",
      } as const)
    : { thread };

/** The workflow, over the service that keeps a paper's files and history. */
export const reviewLoop = (papers: PaperRepository["Service"]) =>
  workflow(
    REVIEW_LOOP,
    { version: 1, payload: Payload, asks: { decision: "Paper decisions" } },
    Effect.fnUntraced(function* (paper) {
      yield* title(paper.title);
      yield* tags([researchRunTag(paper.projectId)]);
      const save = (name: string, message: string) =>
        step(name, { returns: Saved }, papers.commit(paper.cwd, message));

      const first = yield* step("round", { returns: Schema.Number }, papers.nextRound(paper.cwd));
      let asked = paper.request.trim();
      const works = (role: ResearchRole) =>
        paper.tasks === undefined || paper.tasks[role] !== undefined;
      let findings: ReadonlyArray<ResearchFinding> = [];
      let needs: ReadonlyArray<string> = [];
      let authorThread: AgentThread | undefined;
      let librarianThread: AgentThread | undefined;

      for (let round = first; round < first + MAX_ROUNDS; round++) {
        const name = roundName(round);
        const starts = round === first;
        const remarks = yield* step(
          `remarks/${name}`,
          { returns: Schema.String },
          papers.remarks(paper.cwd).pipe(Effect.map(openRemarks)),
        );
        const [author, librarian] = yield* Effect.all(
          [
            !starts || works("author")
              ? agent(`author/${name}`, {
                  brief: authorBrief(
                    paper,
                    remarks,
                    (starts && paper.tasks?.author) || asked,
                    findings,
                  ),
                  returns: AuthorReport,
                  timeout: AGENT_TIME,
                  ...member(paper, "author", authorThread),
                })
              : Effect.succeed(null),
            // After the first round the librarian works only when the author asked for sources.
            (starts ? works("librarian") : needs.length > 0)
              ? agent(`librarian/${name}`, {
                  brief: librarianBrief(
                    paper,
                    remarks,
                    (starts && paper.tasks?.librarian) || asked,
                    needs,
                  ),
                  returns: LibrarianReport,
                  timeout: AGENT_TIME,
                  ...member(paper, "librarian", librarianThread),
                })
              : Effect.succeed(null),
          ],
          { concurrency: 2 },
        );
        authorThread = author?.thread ?? authorThread;
        librarianThread = librarian?.thread ?? librarianThread;
        needs = author?.value.needs ?? [];
        const done = author?.value.summary ?? librarian?.value.summary ?? "Before the review";
        const draft = yield* save(`draft/${name}`, `${name}: ${firstLine(done)}`);
        if (starts && !works("reviewer")) return;

        const { value: review } = yield* agent(`reviewer/${name}`, {
          brief: reviewerBrief(paper, round, remarks, (starts && paper.tasks?.reviewer) || ""),
          title: `Reviewer ${name}`,
          returns: ResearchReview,
          model: paper.team.reviewer,
          project: paper.projectId,
          // Its own checkout, so the reviewer cannot change what it reviews.
          workspace: { type: "worktree", baseRef: draft.branch },
          runtimeMode: "auto",
          timeout: AGENT_TIME,
        });
        yield* step(
          `review/${name}`,
          { returns: Saved },
          papers
            .recordReview(paper.cwd, round, review)
            .pipe(Effect.andThen(papers.commit(paper.cwd, `${name}: review, ${review.verdict}`))),
        );

        const answer = yield* ask(`decision/${name}`, {
          title:
            review.verdict === "pass"
              ? `${name}: the reviewer accepts the paper. What next?`
              : `${name}: the reviewer asks for changes. What next?`,
          kind: "decision",
          data: { summary: review.summary, findings: review.findings.length },
          choices: [
            { value: "Revise", description: "Start another round with the reviewer's findings." },
            { value: "Accept", description: "Keep the paper as it is and end the loop." },
            { value: "Stop", description: "End here. Nothing is lost." },
          ],
        });
        const choice = Option.match(answer, {
          onNone: () => ({ choice: "Stop", reason: undefined }),
          onSome: (given) => ({ choice: given.choice as string, reason: given.reason }),
        });
        yield* step(
          `recorded/${name}`,
          { returns: Saved },
          papers
            .recordDecision(paper.cwd, round, choice.choice, choice.reason)
            .pipe(Effect.andThen(papers.commit(paper.cwd, `${name}: ${choice.choice}`))),
        );
        if (choice.choice === "Accept") return;
        if (choice.choice === "Stop") return yield* stop("Stopped by the researcher");
        findings = review.findings;
        asked = choice.reason?.trim() ?? "";
      }
      return yield* stop(`${MAX_ROUNDS} rounds without a decision to accept`);
    }),
  );

const firstLine = (text: string) => text.trim().split("\n")[0]!.slice(0, 72) || "Draft";
