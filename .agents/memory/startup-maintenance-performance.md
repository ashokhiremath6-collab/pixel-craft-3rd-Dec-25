---
name: Startup maintenance performance
description: Keep startup database repairs efficient without dropping safeguards required by production migration history.
---

Use set-based checks and bulk writes for idempotent startup repairs. Avoid per-workspace or per-item database-query loops before the server begins listening.

**Why:** Live autoscale instances were observed spending about 20 seconds starting before accepting requests. Repeating small database checks serially adds network round trips to every cold start. Production also relies on startup safeguards because older migrations have been skipped, so removing those safeguards purely for speed is unsafe.

**How to apply:** Preserve required schema and workspace-isolation safeguards when optimizing startup. Batch independent reads and missing-row inserts; do not silently skip repairs or move authorization-critical backfills behind incoming requests.
