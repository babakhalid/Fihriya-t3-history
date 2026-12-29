# Development

## Run it

You need Node 26 (see `engines` in `package.json`) and pnpm 12.

```sh
pnpm install
node scripts/dev-runner.ts dev:desktop --home-dir ./.fihriya-dev   # the Mac app
node scripts/dev-runner.ts dev --home-dir ./.fihriya-dev           # in a browser: open the printed pairing URL
```

- Use a data folder of its own with `--home-dir`. Never point a development server at the folder an installed Fihriya uses.
- Papers go to `~/Fihriya`. Set `FIHRIYA_PAPERS_DIR` to use another folder.
- Do not set `VITE_HTTP_URL` or `VITE_WS_URL`. Vite already proxies the API.

## Check it

The commands below are in `node_modules/.bin`.

```sh
effect-tsgo vp check --fix        # format, lint and types
vp test run <files>               # tests
node scripts/i18n-check.ts        # translations match the source
```

After you change text in the app, run `vp run i18n:generate` in `apps/web` or `apps/desktop`.

## Build the Mac app

```sh
vp run dist:desktop:dmg:arm64
```

The build goes to `release/`. It needs the Xcode Command Line Tools and Rust.

## Releases

- An installed app looks for updates in the releases of this repository.
- It reads its model list and its help pages from the `fihriya-v3` branch. Keep that branch, and push changes to it as well as to `main`.

## Taking in changes from T3 Code

Fihriya started from T3 Code and has renamed its packages, variables and files, so a plain merge conflicts almost everywhere. Take single fixes by hand instead.
