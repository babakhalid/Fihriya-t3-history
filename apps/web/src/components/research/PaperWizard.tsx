import type { EnvironmentId, ProjectId } from "@fihriya/contracts/baseSchemas";
import type { ResearchTeam } from "@fihriya/contracts/research";
import { squashAtomCommandFailure } from "@fihriya/client-runtime/state/runtime";
import { T, useGT } from "gt-react";
import { LockIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import type { ComposerFileAttachment } from "../../composerDraftStore";
import {
  getUploadedAttachments,
  refreshExpiredAttachmentUploads,
} from "../../lib/attachmentUploadQueue";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { toastManager } from "../ui/toast";
import { WizardSteps } from "../ui/wizard";
import { LoadingScreen } from "../LoadingMark";
import { GitHubAccount, Row, useGitHubAccount } from "./GitHubAccount";
import { PaperUploads } from "./PaperUploads";
import { defaultTeam } from "./research.logic";
import { TeamPicker } from "./TeamPicker";
import { useTeamModels } from "./useTeamModels";

/** A step's parts arrive one just after the other. Nothing waits for them. */
const STEP =
  "flex flex-col gap-6 motion-safe:*:animate-rise motion-safe:*:not-first:animate-rise-next";

type Step = "agents" | "team" | "paper" | "history";

/** Makes a paper in steps: the agents when `agents` is given, the team, the paper, its history. */
export function PaperWizard({
  environmentId,
  agents,
  onCreated,
  onSkip,
}: {
  readonly environmentId: EnvironmentId;
  /** The first step of a first run, with its own headline. */
  readonly agents?: ReactNode;
  readonly onCreated: (projectId: ProjectId) => void | Promise<void>;
  readonly onSkip?: () => void;
}) {
  const gt = useGT();
  const ids = { form: useId(), title: useId(), question: useId() };
  const steps: ReadonlyArray<Step> =
    agents === undefined ? ["team", "paper", "history"] : ["agents", "team", "paper", "history"];
  const [index, setIndex] = useState(0);
  const step = steps[index]!;
  const { defaults } = useTeamModels(environmentId);
  const [picked, setPicked] = useState<ResearchTeam | null>(null);
  // Follows the agents as they get ready, until the researcher picks.
  const team = picked ?? defaultTeam(defaults);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [finished, setFinished] = useState<ReadonlyArray<ComposerFileAttachment>>([]);
  const [references, setReferences] = useState<ReadonlyArray<ComposerFileAttachment>>([]);
  // Asked from the start, so the last step opens with the answer.
  const github = useGitHubAccount(environmentId);
  const [creating, setCreating] = useState(false);
  const create = useAtomCommand(serverEnvironment.createResearchPaper, { reportFailure: false });
  const papers = useEnvironmentQuery(
    serverEnvironment.researchPapers({ environmentId, input: {} }),
  );

  // A review can do without a question: there is a paper to look at.
  const described =
    title.trim() !== "" && (reviewing ? finished.length > 0 : question.trim() !== "");
  const done = (of: Step) => (of === "paper" ? described : of === "history" || team !== null);
  const canOpen = (target: number) => !creating && steps.slice(0, target).every(done);
  const next = () => {
    if (canOpen(index + 1)) setIndex(index + 1);
  };

  const submit = async (publish: boolean) => {
    if (team === null || !described || creating) return;
    setCreating(true);
    const underReview = reviewing ? finished : [];
    const files = [...underReview, ...references];
    // Waits for the last ones, and sends those again that the server no longer has.
    await refreshExpiredAttachmentUploads({ environmentId, images: files });
    const uploaded = getUploadedAttachments({ environmentId, images: files });
    if (uploaded === null) {
      setCreating(false);
      setIndex(steps.indexOf("paper"));
      toastManager.add({
        type: "error",
        title: gt`Some files did not upload`,
        description: gt`Upload them again or remove them.`,
      });
      return;
    }
    const uploads = uploaded.map(({ id, name }) => ({ attachmentId: id, name }));
    const result = await create({
      environmentId,
      input: {
        title: title.trim(),
        question:
          question.trim() || gt`Is this paper sound, well supported by its sources and clear?`,
        team,
        publish,
        underReview: uploads.slice(0, underReview.length),
        references: uploads.slice(underReview.length),
      },
    });
    if (result._tag === "Failure") {
      setCreating(false);
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not create the paper`,
        description: error instanceof Error ? error.message : gt`Try again.`,
      });
      return;
    }
    papers.refresh();
    const { projectId, warning, repositoryUrl } = result.value;
    if (warning !== null) {
      toastManager.add({
        type: "warning",
        title: gt`The paper is ready, with one problem`,
        description: warning,
        timeout: 0,
      });
    } else if (repositoryUrl !== null) {
      toastManager.add({
        type: "success",
        title: gt`Private repository created`,
        description: repositoryUrl,
      });
    }
    // The loading screen stays until the paper's page is there.
    await Promise.resolve(onCreated(projectId)).finally(() => setCreating(false));
  };

  const names: Record<Step, string> = {
    agents: gt`Agents`,
    team: gt`Team`,
    paper: gt`Paper`,
    history: gt`History`,
  };
  const connected = github.state.status === "connected";

  return (
    <div className="flex flex-1 flex-col gap-10">
      {creating ? (
        <div className="fixed inset-0 z-50">
          <LoadingScreen>{gt`Creating your paper…`}</LoadingScreen>
        </div>
      ) : null}
      <WizardSteps
        steps={steps.map((name) => names[name])}
        currentStep={index}
        onStepChange={setIndex}
        isStepDisabled={(target) => !canOpen(target)}
      />

      {/* Stays mounted, so an agent that is still installing goes on in the next steps. */}
      {agents === undefined ? null : (
        <div hidden={step !== "agents"} className="motion-safe:animate-rise">
          {agents}
        </div>
      )}

      {step === "team" ? (
        <section className={STEP}>
          <Headline title={gt`Who does what?`} detail={gt`Three roles, one model for each.`} />
          {team === null ? (
            <p className="text-sm text-muted-foreground">
              <T>No agent is ready yet. Set one up first.</T>
            </p>
          ) : (
            <div>
              <TeamPicker
                environmentId={environmentId}
                team={team}
                onChange={setPicked}
                onConnectModels={agents === undefined ? undefined : () => setIndex(0)}
              />
            </div>
          )}
          {team !== null && team.author.instanceId === team.reviewer.instanceId ? (
            <p className="text-xs text-muted-foreground">
              <T>A reviewer from another provider makes the review more independent.</T>
            </p>
          ) : null}
        </section>
      ) : null}

      {step === "paper" ? (
        <form
          id={ids.form}
          className={STEP}
          onSubmit={(event) => {
            event.preventDefault();
            next();
          }}
        >
          <Headline
            title={gt`What are you working on?`}
            detail={gt`A first idea is enough. You can refine it later.`}
          />
          <ToggleGroup
            value={[reviewing ? "review" : "write"]}
            onValueChange={([next]) => {
              if (next !== undefined) setReviewing(next === "review");
            }}
            aria-label={gt`What the team does`}
          >
            <Toggle value="write">{gt`Write a paper`}</Toggle>
            <Toggle value="review">{gt`Review a paper`}</Toggle>
          </ToggleGroup>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.title} className="text-sm text-foreground">
              <T>Working title</T>
            </label>
            <Input
              id={ids.title}
              autoFocus
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.question} className="text-sm text-foreground">
              {reviewing ? gt`What should the review look at? (optional)` : gt`Research question`}
            </label>
            <Textarea
              id={ids.question}
              value={question}
              maxLength={2000}
              rows={reviewing ? 2 : 4}
              placeholder={
                reviewing
                  ? gt`For example: the statistics, or the rules of a journal.`
                  : gt`What do you want to find out?`
              }
              onChange={(event) => setQuestion(event.currentTarget.value)}
            />
          </div>
          {reviewing ? (
            <PaperUploads
              environmentId={environmentId}
              label={gt`The paper to review`}
              detail={gt`Drop the paper here, with its appendices if it has any.`}
              files={finished}
              onAdd={(added) => setFinished((files) => [...files, ...added])}
              onRemove={(removed) => setFinished((files) => files.filter((f) => f !== removed))}
            />
          ) : null}
          <PaperUploads
            environmentId={environmentId}
            label={gt`References (optional)`}
            detail={gt`Drop papers you already have here. The team reads them first.`}
            files={references}
            onAdd={(added) => setReferences((files) => [...files, ...added])}
            onRemove={(removed) => setReferences((files) => files.filter((f) => f !== removed))}
          />
        </form>
      ) : null}

      {step === "history" ? (
        <section className={STEP}>
          <Headline
            title={gt`Keep a copy on GitHub?`}
            detail={gt`Every change, review and decision, in a private repository.`}
          />
          <div className="divide-y divide-border/60 rounded-xl border border-border/60 *:p-4">
            <div>
              <GitHubAccount environmentId={environmentId} github={github} />
            </div>
            {connected ? (
              <div>
                <Row
                  title={gt`Repository`}
                  detail={gt`Only you can see it. You can change this later on the paper's page. Sources and the files you add are never uploaded.`}
                  action={
                    <span className="flex items-center gap-1.5 text-sm text-foreground">
                      <LockIcon aria-hidden className="size-3.5 text-muted-foreground" />
                      <T>Private</T>
                    </span>
                  }
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <footer className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/60 pt-6">
        {index > 0 ? (
          <Button variant="ghost" disabled={creating} onClick={() => setIndex(index - 1)}>
            <T>Back</T>
          </Button>
        ) : onSkip ? (
          <Button variant="ghost" onClick={onSkip}>
            <T>Skip for now</T>
          </Button>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {step === "history" ? (
            <>
              <Button variant="ghost" disabled={creating} onClick={() => void submit(false)}>
                <T>Create without GitHub</T>
              </Button>
              <Button disabled={creating || !connected} onClick={() => void submit(true)}>
                <T>Create paper</T>
              </Button>
            </>
          ) : step === "paper" ? (
            // The form's own button, so Enter in the title continues too.
            <Button key="paper" type="submit" form={ids.form} disabled={!described}>
              <T>Continue</T>
            </Button>
          ) : (
            <Button key="next" disabled={!canOpen(index + 1)} onClick={next}>
              <T>Continue</T>
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}

function Headline({ title, detail }: { readonly title: string; readonly detail: string }) {
  return (
    <h1 className="text-2xl font-semibold tracking-tight text-foreground">
      {title} <span className="text-muted-foreground">{detail}</span>
    </h1>
  );
}
