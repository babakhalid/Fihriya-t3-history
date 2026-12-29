# FAQ

## What does Fihriya cost?

The app is free and open source. You pay only for the models you use, through your own subscription or an API key. Models that run on your Mac cost nothing.

## Where are my papers?

In `~/Fihriya`, one folder for each paper: the manuscript, sources, evidence, experiments and reviews. The history is in Git.

## Does any of my text leave my computer?

The parts an agent reads go to the provider of the model you chose, such as Anthropic or OpenAI. With LM Studio or Ollama, the model runs on your Mac. Fihriya has no account and no usage tracking.

## Can I review a paper I have already written?

Yes. Choose **Review a paper** when you start, add your file, and say what the review should look at.

## Can the agents submit my paper?

No. They draft, check and suggest. You decide when a paper is accepted, and you submit it yourself.

## Can I add a bunch of accounts for one provider?

You can add a separate account, for example one for work and one for yourself: see [Codex](./providers-codex.md) and [Claude](./providers-claude.md). Fihriya does not switch between accounts to get around a provider's limits.

## Which computers does it run on?

Macs with Apple Silicon, M1 or later.

## Why is my provider not showing up?

Usually its command line program is not installed or not signed in. Sign in first, for example with `codex login` or `claude auth login`, then look in **Settings → Providers**.
