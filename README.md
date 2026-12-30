# Whitewater Group Events Portal

The group sales portal for the U.S. National Whitewater Center, live at
**groupsales.whitewater.org**.

- **Staff** (`/admin`): coordinators and managers work the sales pipeline, events, room calendar, contracts and companies.
- **Clients** (`/e/<token>`): each booked group gets a private link for its checklist, schedule, uploads, vendors and contract signing.

| System | Role |
| --- | --- |
| GoHighLevel (GHL) | CRM and system of record: contacts, opportunities, pipeline, client email/SMS |
| Supabase | Postgres database, auth, file storage |
| PandaDoc | Proposals/contracts, signatures, payments |
| Mailgun | The portal's own emails (password reset, coordinator notices) |
| Salesforce | Read-only archive of past bookings, imported once |
| Vercel | Hosting; every push to `main` deploys production |
| Sentry | Error tracking: server, browser and background-sync failures (needs `NEXT_PUBLIC_SENTRY_DSN`; always off under `npm run dev`) |

## Getting started

Requirements: Node 22 (see `.nvmrc`), npm.

```bash
npm install
cp .env.example .env.local   # then fill in values (ask Austin)
npm run dev                  # http://localhost:3000
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run check` | Type check + lint + tests. Run before every push (the pre-push hook and CI run it too) |
| `npm test` | Tests only (`node --test`, about 1 s, no database needed) |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run build` | Production build |

One-time setup per clone, to turn on the pre-push check:

```bash
git config core.hooksPath .githooks
```

## Deploying

- **Production:** a push to `main` deploys to Vercel. Production env vars live in Vercel.
- **Database changes** are SQL files in `supabase/migrations/`. Apply them to the hosted database *before* pushing code that needs them:

```bash
npx supabase db push --db-url "postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres"
```

- After a migration, regenerate `src/types/database.generated.ts` (the command is in the header of `src/types/database.ts`). The app imports `database.ts`, which narrows check-constrained columns.

## Where things are

| Path | What |
| --- | --- |
| `src/app/admin/**` | Staff screens (pages + server actions) |
| `src/app/e/[token]/**` | Client portal |
| `src/app/api/**` | Route handlers: staff APIs, GHL and PandaDoc webhooks, client contract signing |
| `src/lib/**` | Data access and business rules (GHL, PandaDoc, Supabase, email, dates) |
| `src/proxy.ts` | Next 16 "middleware": session refresh and `/admin` routing |
| `supabase/migrations/` | Database schema, in order |
| `tests/` | `node:test` suites that import `.ts` directly |
| `docs/manual.md` | User guide for coordinators, rendered at `/admin/manual` |
| `docs/developer-notes.md` | Engineering record: architecture, sync rules, GHL/PandaDoc setup, changelog |
| `docs/ghl-custom-fields.md` | Every GHL custom field the app reads or writes |
| `docs/audit-*.md` | Periodic performance/security/standards audits |

Start with `docs/developer-notes.md`; it explains how the systems fit together and why.
