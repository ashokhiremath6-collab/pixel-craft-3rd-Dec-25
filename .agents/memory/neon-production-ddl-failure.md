---
name: Neon production DDL silently fails in Drizzle migrations
description: ALTER TABLE in Drizzle's runMigrations() silently fails in Neon production; server still starts, causing runtime column-not-found crashes.
---

## Current migration path

On 2026-12-07, the database classification service identified `DATABASE_URL` as Replit-managed development. Use the supported development-schema and Publish flow for new tables and columns, not runtime DDL or a custom production migration. Recheck the classification before future migration advice.

**Why:** The incident below concerns an older runtime migration path. It does not mean managed Publish cannot add schema, and it must not lead to removing a legitimately required new feature's columns.

**How to apply:** Read the database skill, confirm the connection classification, apply additive schema in development, and let the user publish. Do not transfer database ownership or run production DDL.

A successful deployment status does not establish that the production schema matches the feature. Before advising another refresh or publish for a repeated scheduling failure, compare the actual production columns and the pending managed Publish diff.

**Why:** Production scheduling returned missing-column errors despite the deployment being marked successful; the required schema changes were still pending.

**How to apply:** Keep published bundle verification separate from read-only database verification. Explain the missing schema explicitly and review any destructive or compatibility warnings before publication.

## Historical incident
Never rely on Drizzle's `migrate()` to apply DDL (ALTER TABLE / CREATE INDEX) against the Neon production database. The runtime database user lacks DDL permissions, so the statement fails without throwing — Drizzle marks it applied in `__drizzle_migrations`, and the server starts normally. Subsequent ORM queries that reference the missing column crash with `column "X" does not exist`.

**Confirmed patterns that ALL fail silently:**
- `ALTER TABLE foo ADD COLUMN bar ...;`
- `DO $$ BEGIN IF NOT EXISTS (...) THEN ALTER TABLE ...; END IF; END $$;` — the DO block itself does not raise an error, Drizzle sees success, but the column is never added.

**Why:** Neon production uses a restricted runtime role; DDL must go through a privileged path. The Drizzle server-startup migrator uses the runtime role from `DATABASE_URL`.

**Safe alternative for computed boolean flags:**
Instead of adding a column, use a live SQL subquery in the SELECT:
```js
myFlag: sql<boolean>`EXISTS (SELECT 1 FROM other_table WHERE ...)`,
```
This requires zero schema changes and is always accurate.

**How to apply:**
- For new columns: prefer live subqueries or post-fetch JS computation rather than ALTER TABLE.
- Do not add runtime "self-healing" DDL. For a required new column on the current managed database, use the supported Publish schema flow above.
- For data-only migrations (DELETE, UPDATE, INSERT): these DO work because they don't need DDL permissions. Separate DDL from DML into different migrations.
- Confirm column existence in production via: `SELECT column_name FROM information_schema.columns WHERE table_name = 'X'` with `environment: "production"` in executeSql.
