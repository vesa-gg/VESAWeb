# VESAWeb: notes for coding agents

Instructions for any coding agent (and any developer) working in this repo. Agent-specific files such as `CLAUDE.md` point here.

## What this is

The VESA website: an Angular 22 app (`src/app`) plus a Cloudflare Worker (`worker/src`) that serves its API. The Worker reaches Nhost, Discord and Google Sheets.

## Business rules live in core

League and scrim rules belong to [`@vesa-gg/core`](https://github.com/vesa-gg/core), which this repo pins in `package.json` (`github:vesa-gg/core#vX.Y.Z`). The Worker calls core's services through `@vesa-gg/core/web` (built in `worker/src/core-services.ts`). Don't reimplement a rule here; change it in core and bump the pin.

**Read core's docs before changing anything core covers** (signups, change requests, applications, permissions). They're installed with the package:

- `node_modules/@vesa-gg/core/docs/README.md`: an index of core's feature briefs and ADRs.
- Then the brief and every ADR the change touches. They're the rules at the core version this repo pins.

Some rules core can't enforce itself, and the website does: for example, which players must be in the League Discord (core ADR 0006, in `worker/src/league-signup.ts` `fillNames`). Follow core's docs there too. If the website needs a rule to change, change the doc in core first.

If `node_modules/@vesa-gg/core/docs/` is missing (a core version from before it shipped its docs), read them on GitHub at the pinned tag.

## This repo's own decisions

`docs/features/` holds briefs for how pages look and behave, and `docs/specs/` the details. Rules and data belong in core's briefs.

`docs/adr/` holds decisions that are only about the website, for example [0002](docs/adr/0002-forms-validate-on-submit-instead-of-disabling-buttons.md): forms check on submit and say what's missing, instead of disabling their buttons.

## Commands

- `npm ci`: install.
- `npm test`: unit tests (vitest through `ng test`; add `--watch=false` for one run).
- `npm run build`: production build.
- `npm run worker:check`: type-check the Worker. PR checks run it.
- `npm run worker:bundle`: bundle the Worker without deploying.
- Local stack: `npm run worker:dev` (Worker on :8787) and `npm run start:local` (app against a local Nhost). See `DEPLOYMENT.md` for environments and secrets.
