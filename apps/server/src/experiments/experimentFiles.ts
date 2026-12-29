// What an experiment looks like in the paper's folder, without any reading or writing.
import type { ExperimentPlan } from "@t3tools/contracts/experiment";

export const toJson = (value: unknown) => JSON.stringify(value);

export const EXPERIMENTS_FOLDER = "experiments";
export const EXPERIMENT_RULES_HEADING = "## Experiments";

/** How the orchestrator and the agents work with experiments, as part of a paper's `AGENTS.md`. */
export const EXPERIMENT_RULES = `${EXPERIMENT_RULES_HEADING}

Evaluations of models, computations, proofs by computer, simulations and data analyses run through the \`experiments\` tool, never as a command of your own, so that the researcher sees every run in the Experiments tab. Every agent has the tool.

1. \`list\` shows the experiments, the places that can run them (this computer, Docker, Modal, Daytona, Hugging Face Jobs, boat.dev, the researcher's own cluster) and the connected models.
2. \`propose\` a plan: the question, the method, the command, the metrics, and which result would answer the question, decided before the first run. It returns a folder such as \`experiments/E001/\`. Write the code and its small input files there. Only that folder is sent to another computer.
3. The command runs in that folder. The program saves what it makes in the folder named by \`RESULTS_DIR\`, and its numbers in \`RESULTS_DIR/metrics.json\`, as one flat object such as \`{"accuracy": 0.91, "n": 500}\`. Fix random seeds and print progress. For Python, \`uv run --with numpy run.py\` needs no setup.
4. The researcher approves the plan in the Experiments tab: where it runs, for how long, and how many runs. Never claim that they did. Start with a small, cheap run. Within the approval, change the code and \`run\` it again with a \`note\` that says what is different. Another command, place, GPU, image, model or time needs a new approval.
5. To call a connected model, name it in \`models\`. \`FIHRIYA_MODELS\` then holds a JSON list with \`model\`, \`base_url\` and \`api_key_env\` for an OpenAI-compatible client. Never print or save a key.
6. Report every run, also the failed ones and the ones that contradict the hypothesis. Never present only the best. A number in the paper names its run, such as \`E001/002\`, in \`evidence/ledger.md\`.
7. The reviewer checks numbers against \`experiments/E001/runs/002/\` and may run an approved experiment again.
`;

/** What the researcher approved. Any other value needs a new approval. */
export const approvedTerms = (plan: ExperimentPlan) =>
  JSON.stringify([plan.command, plan.compute, plan.gpu, plan.minutes, plan.image, plan.models]);

const numbered = (names: ReadonlyArray<string>, pattern: RegExp) =>
  Math.max(0, ...names.map((name) => Number(pattern.exec(name)?.[1] ?? 0))) + 1;
const threeDigits = (value: number) => String(value).padStart(3, "0");

export const nextExperiment = (names: ReadonlyArray<string>) =>
  `E${threeDigits(numbered(names, /^E(\d{3})$/))}`;
export const nextRun = (names: ReadonlyArray<string>) => threeDigits(numbered(names, /^(\d{3})$/));

const METRICS_MAX = 100;

/** The numbers of a run. Anything else in the file is left out, and so is a file that is not JSON. */
export const parseMetrics = (text: string): Readonly<Record<string, number>> => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .map(([name, entry]) => [name, typeof entry === "boolean" ? Number(entry) : entry] as const)
      .filter((entry): entry is [string, number] => Number.isFinite(entry[1]))
      .slice(0, METRICS_MAX),
  );
};
