<p align="center">
  <a href="https://www.fihriya.com">
    <img src="./assets/prod/fihriya-web-icon-192x192.png" width="80" height="80" alt="Fihriya logo" />
  </a>
</p>

<h1 align="center">Fihriya</h1>

<p align="center">Write research papers with agents that check each other.</p>

<p align="center">
  <a href="https://github.com/babakhalid/recursive_research/releases/latest"><strong>Download for Mac</strong></a> ·
  <a href="https://www.fihriya.com">Website</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://github.com/babakhalid/recursive_research/issues">Report a problem</a>
</p>

<p align="center">
  <img src="./docs/images/fihriya.webp" width="100%" alt="Fihriya with a sample paper: the orchestrator sums up a review, and the Team tab asks whether to revise, accept or stop" />
</p>

Fihriya is a free, open source Mac app for writing research papers with AI agents. One agent finds the sources, one writes and one reviews. You talk to an orchestrator that leads them, and you make every decision.

## What it does

- **A team with three roles.** The Author writes, the Reviewer checks the draft on its own copy, and the Librarian finds sources. Give each role a different model, so one checks another.
- **A real manuscript.** You and the agents work in the same document. Follow the changes, leave remarks on a sentence, and export to Word or PDF.
- **Review rounds.** The Reviewer lists its findings. You choose Revise, Accept or Stop.
- **A claim ledger.** It links statements in the paper to a page, a table or an experiment run.
- **Experiments.** An agent proposes a plan and its code. You approve where it runs, for how long and how many times. Every run keeps its code, log and numbers.
- **Your models.** Use your Claude or ChatGPT subscription, open models from Hugging Face, or a model on your Mac with LM Studio or Ollama.
- **Your usage.** See the limits, tokens and estimated cost of your connected agents.

Agents never accept a paper and never submit one. You do.

## Your work stays yours

- A paper is an ordinary folder on your Mac, with its history in Git. You can also keep it in a private GitHub repository.
- Fihriya has no account, no servers of its own and no usage tracking.
- The text an agent reads goes to the provider of the model you chose. With a local model, it stays on your Mac.
- The app contacts GitHub for updates, its model list and model prices.

## Install

You need a Mac with Apple Silicon (M1 or later).

1. Download the `.dmg` from the [latest release](https://github.com/babakhalid/recursive_research/releases/latest).
2. Open it and drag Fihriya to Applications.
3. Follow the setup: choose a model for each role, then start a paper or bring your own.

There is no version for Intel Macs, Windows or Linux yet.

Experiments run on your Mac or on a cluster you reach with SSH. Docker, Modal, Daytona, Hugging Face Jobs and boat.dev are early previews.

## Build it yourself

You need Node 26 and pnpm 12.

```sh
git clone https://github.com/babakhalid/recursive_research.git
cd recursive_research
pnpm install
node scripts/dev-runner.ts dev:desktop --home-dir ./.fihriya-dev
```

See [Development](./docs/development.md) for the checks, the tests and the Mac build.

## The name

Fihriya honours Fatima al-Fihriya. By tradition, she founded al-Qarawiyyin in Fez in the ninth century, often called the world's oldest university still open.

## Licence and credits

Fihriya is under the [MIT licence](./LICENSE).

It is an unofficial fork, based on the [T3 Code](https://github.com/pingdotgg/t3code) source code, copyright T3 Tools Inc., under the MIT licence. Fihriya is not affiliated with, endorsed by or maintained by T3 Tools, Inc. It also includes [Pi](https://github.com/earendil-works/pi), [uv](https://github.com/astral-sh/uv) and [pandoc](https://pandoc.org), each under its own licence.
