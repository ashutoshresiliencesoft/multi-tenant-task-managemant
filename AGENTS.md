# Multi-tenant task management

Express 5 + TypeScript (ESM) API. Organizations share one database; users, teams, and tasks belong to an organization. Postgres via Drizzle. Request validation is Zod once routes exist.

## Commands

- Dev server: `npm run dev` (nodemon + tsx, `src/index.ts`)
- One-shot: `npm start`
- Generate a migration after a schema change: `npx drizzle-kit generate`
- Apply migrations: `npx drizzle-kit migrate`
- There is no test runner. `npm test` is a stub. Do not add a framework unless asked.

`drizzle.config.ts` reads `DATABASE_URL` through `dotenv/config`. The HTTP entry does not load `.env` yet and listens on port 3000. When wiring the server, load dotenv and use `PORT` (default 3000).

## Layout

- `src/index.ts` — Express app
- `src/db/index.ts` — Drizzle client (empty until the pool is wired)
- `src/db/schema/<table>.ts` — one table per file; `drizzle.config.ts` points at that folder
- Generated SQL goes in `drizzle/`

Keep new tables in `src/db/schema`. Add `src/routes/` only when `src/index.ts` is no longer a single screen.

## Tenancy

Every users, teams, team_members, and tasks query filters by `organizationId`. A row from another organization is a bug, including joins through team or assignee. `PLATFORM_ADMIN` is the only role that may act across organizations. `ORG_ADMIN`, `MANAGER`, and `MEMBER` stay inside their own org.

Foreign keys to `organizations.id` and `users.id` use `integer()`, as in `teams` and `tasks`. Do not copy `users.organizationId`, which is declared with `serial()`.

## Schema (do not rename casually)

- Org and user status: `ACTIVE` | `INACTIVE`
- Roles: `PLATFORM_ADMIN` | `ORG_ADMIN` | `MANAGER` | `MEMBER` (`MEMBER` is the user default)
- Task status: `todo` | `progress` | `completed` (lowercase; default `todo`)
- Deleting an organization cascades to its users, teams, and tasks. Deleting a user sets `teams.managerId` and `tasks.assignedTo` to null. `tasks.createdBy` has no `onDelete`.
- `team_members` is unique on `(teamId, userId)`.

Never return `users.password` from an API. When auth is added, store a hash. Never log passwords or `DATABASE_URL`.

## TypeScript and style

`tsconfig` is strict with `verbatimModuleSyntax`, `exactOptionalPropertyTypes`, and `noUncheckedIndexedAccess`. `"types": []` disables automatic `@types` inclusion; import Node APIs from `node:*` when you need them.

Local imports use the `.js` extension (`nodenext`). Match the file you edit: schema files use double quotes and omit semicolons; `src/index.ts` uses single quotes and semicolons. Indent source with 4 spaces.

Validate request bodies with Zod. Do not commit `.env`, `node_modules/`, or generated `drizzle` metadata that contains credentials.
