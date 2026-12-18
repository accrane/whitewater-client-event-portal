# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices. (Middleware is `src/proxy.ts`.)

# Commands

- `npm run check`: type check, lint and tests. It must pass before you push or open a pull request.
- `npm test`: tests only (`node:test`, importing `.ts` directly, about 1 s).
- See README.md for setup, deploy and the folder map.

# Rules that keep this app safe

- **All database access uses the Supabase service-role client.** Row-level security is on for every table with no policies, so the browser's anon key can read nothing. That means **every server action and route handler must check the caller itself**:
  - Staff: `requireStaffUser()` (actions) / `requireStaffApiUser()` (API routes).
  - Managers only: `requireAdminUser()`. Examples: deleting events, users, companies, settings, assigning coordinators, resetting a client link.
  - Clients: the portal token, resolved with `getClientPortalEventByToken()`. Always scope writes to that event's id.
- **Coordinators can see every coordinator's work** (decision 2026-11-30). The "own events" view is a filter, not a security boundary, so manager-only actions are the boundary.
- **Never call GoHighLevel once per card or row at view time.** The pipeline holds 140–250 open opportunities at peak. Batch, cache, or move the work to `after()`.
- **External calls go through `vendorFetch`** (`src/lib/http/vendor-fetch.ts`), which applies timeouts and safe retries.
- **HTML from users or vendors is sanitized** (`src/lib/html`) before it is stored and again before it is rendered.
- **Errors go to Sentry** (off until `NEXT_PUBLIC_SENTRY_DSN` is set). Never put client contact data or portal tokens in error messages or Sentry tags; `src/lib/observability/sentry-scrub.ts` strips `/e/<token>`, but don't rely on it.
- **Webhook secrets are compared in constant time** (`webhookSecretMatches`, `timingSafeEqual`).
- **Server modules start with `import "server-only"`**, except ones `scripts/` load through `tsx`. Staff `/api/*` routes are same-origin only (`src/proxy.ts`); add new server-to-server webhooks to `isServerToServerApiPath`.
- **Database types are generated** (`src/types/database.generated.ts`); regenerate after a migration (command in `src/types/database.ts`).

# Needs Austin's approval first

- Pushing to `main`: it deploys production. Agents work on a branch and open a pull request.
- Applying a migration to the hosted database.
- Anything that sends email/SMS to a real contact, changes GHL or PandaDoc data, or moves money.
- Adding a dependency.

# Living docs

Two docs, two audiences — keep them separate:

- `docs/manual.md` is the **user guide**, rendered inside the app at
  `/admin/manual` for coordinators. Plain language: what a screen is for, how a
  step works, what happens automatically. No code paths, env vars, log
  names, or history.
- `docs/developer-notes.md` is the **engineering record**: architecture,
  data/sync reference, PandaDoc internals, configuration, GHL-side setup,
  and the changelog. GHL field details belong in `docs/ghl-custom-fields.md`.

When you ship a feature that changes a workflow, screen, GHL field, or
config, update the right doc(s) in the same change — developer-notes.md
section 6 says exactly what to check.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
