# Haru Control — Agent Instructions

## Context & Documentation
- Read `HARU_CONTROL_INDEX.md` first for the documentation map and current project state.
- Architecture & domain glossary: `docs/PROJECT_CONTEXT.md` and `docs/ARCHITECTURE_DECISIONS.md` (ADRs).
- Active tracking: `docs/BUGS.md`, `docs/TASKS.md`, and `docs/HISTORY.md` (current phase only; archived phases live in `docs/HISTORY_ARCHIVE.md`).
- When `agent-context` is linked (`.tk/` locally or attached in Antigravity Cloud), also read `.tk/repo-profile.md` and `.tk/REPO_MEMORY.md`.

## Non-Negotiable Workspace Rules
1. **Documentation Maintenance (Golden Rule):**
   - Never finish a task, bugfix, or coding session without proactively updating `docs/HISTORY.md` and `docs/TASKS.md` (matching existing `[x]`/`[/]`/`[ ]` checklist style and PT-BR prose).
   - **Token Diet:** When a roadmap phase ends, archive that phase's entries from `docs/HISTORY.md` into `docs/HISTORY_ARCHIVE.md` so `docs/HISTORY.md` holds only the active phase.
2. **Bug Priority (Maximum Priority):**
   - Whenever a bug is reported, follow the `report-bug` skill (`.agents/skills/report-bug/SKILL.md`) to triage, register a sequential `BUG-XXX` in `docs/BUGS.md`, and mirror it at the top of `docs/TASKS.md`. Bugs take priority over planned features.
3. **Explicit Authorization for Commits & Deploys:**
   - Never run `git commit` or `git push` without explicit user approval for that specific commit. Prepare, validate, suggest the commit message, and wait for confirmation.
   - Commit style: Conventional Commits in English, single line, **never include `Co-Authored-By` or any AI attribution**.
4. **Environments & Security (Public Repo):**
   - `main` deploys to Coolify **Dev/Staging**; `production` deploys to Coolify **Production** (real store data — release only via PR/explicit authorization; never run automated tests against production).
   - Never commit secrets, `.env` files, real PII (phone numbers, personal Pix keys, customer data), or hardcoded local paths.
   - Always use `npx prisma migrate deploy` for production migrations (never `db push --accept-data-loss`).

## Quick Commands (Local & Antigravity Cloud)
- Install & Prisma Client: `npm ci --legacy-peer-deps && npm run prisma:generate`
- Quality gates (offline, no DB required): `npm run lint`, `npm test`, `npm run build`
- Database & Dev (requires PostgreSQL): `npm run docker:up`, `npm run prisma:migrate`, `npm run prisma:seed`, `npm start` (API `:3000`, Mobile `:4200`)
- E2E (requires PostgreSQL): `npm run test:e2e` (Playwright Pixel 7)
