# Fihriya

Fihriya is a Mac app for writing research papers with AI agents. A local Node server runs the agents (Claude Code, Codex, Pi and others) and serves the desktop app. It started from the T3 Code source code.

## What must stay true

1. **The researcher decides.** Agents draft, check and suggest. They never accept, close or submit.
2. **Nothing leaves without the user's choice.** No tracking and no servers of ours. Text goes only to the model provider the user picked. Check what a new feature contacts before you add it.
3. **Files are the record.** A paper is an ordinary folder in Git: `paper/`, `evidence/`, `experiments/`, `library/`, `record/`. `fihriya.json` marks it.
4. **It stays fast.** No repeating animations, and nothing heavy on the main thread.

## Terms

- **Paper**: a project with a `fihriya.json`. **Round**: one pass of the review loop (R001, R002, …). **Roles**: Author, Reviewer, Librarian, led by the orchestrator in the chat.
- General terms (environment, project, thread, provider): [glossary](docs/internals/00_glossary.md).

## Do not

- Kill a process by name or path. Kill only what you started, by its PID.
- Use the data folder of an installed app for development. Pass `--home-dir`.
- Set `VITE_HTTP_URL` or `VITE_WS_URL`.
- Commit secrets, plans or scratch files, or open a pull request unasked.
- Delete the `fihriya-v3` branch: installed apps read files from it.

## Where code lives

- `apps/server`: the server. `src/research` is papers and the review loop, `src/experiments` is experiments and connected models.
- `apps/web`: the interface. `src/components/research` is ours. `apps/desktop` wraps it with Electron.
- `packages/contracts`: the messages between them. `packages/client-runtime`: client state. `packages/shared`: helpers.
- `packages/provider-*`: one package for each agent.

Read the matching page in `docs/internals/` before you change an area.

## Style

- The smallest change that solves the problem. Reuse what is here.
- Server features are Effect services with `Effect.fn("Service.operation")`. Clients call them with `createEnvironmentRpcCommand`.
- Exports of `apps/web/src/components/ui` own their look. React effects only synchronize with something outside React, and say why.
- All text in the interface is translated: wrap it, run `vp run i18n:generate`, then `node scripts/i18n-check.ts`.
- Comment only what the code cannot show.
- Check with `effect-tsgo vp check --fix <files>` and `vp test run <files>`. See [development](docs/development.md).
