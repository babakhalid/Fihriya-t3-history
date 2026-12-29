import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowQuestion } from "@t3tools/contracts/workflow";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { roundsOf } from "./research.logic";
import { Decision } from "./TeamPanel";

// As the server sends it: plain choices, with what they do beside them.
const question: WorkflowQuestion = {
  runId: "run-1",
  name: "decision/R001",
  request: {
    title: "R001: the reviewer asks for changes. What next?",
    choices: ["Revise", "Accept", "Stop"],
    choiceDetails: [
      { value: "Revise", description: "Start another round." },
      { value: "Accept", description: "Keep the paper as it is." },
      { value: "Stop", description: "End here." },
    ],
    data: { summary: "A useful thesis. ".repeat(200), findings: 22 },
  },
  askedAt: "",
  thread: null,
};

it("names every choice and sends the picked one with the remarks", async () => {
  const sent: Array<unknown> = [];
  await page.viewport(560, 900);
  const reviewer = { name: "reviewer/R001", status: "completed", threadId: null };
  await render(
    <Decision
      environmentId={EnvironmentId.make("laptop")}
      question={question}
      round={roundsOf([{ ...reviewer, result: { verdict: "revise" } } as never])[0]}
      cwd="/paper"
      onAnswer={(...answer) => {
        sent.push(answer);
        return Promise.resolve(true);
      }}
    />,
  );
  for (const name of ["Revise", "Accept", "Stop"]) {
    await expect.element(page.getByRole("radio", { name })).toBeVisible();
  }
  await expect.element(page.getByText("22 findings", { exact: false })).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm" });
  await expect.element(confirm).toBeDisabled();

  await page.getByText("End here.").click();
  await page.getByRole("textbox").fill("Thank you");
  await confirm.click();
  expect(sent).toEqual([["Stop", "Thank you"]]);
});
