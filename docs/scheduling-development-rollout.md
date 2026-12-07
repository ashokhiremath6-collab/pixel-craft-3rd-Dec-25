# Checklist-first scheduling: development review

## Approved source and preservation

The unchanged `attached_assets/gantt_template.xlsx` is the only authoritative master.
All 249 rows retain their exact source names, positions, outline levels, source IDs
(including blank IDs), and original cell data. They comprise 203 executable tasks,
36 grouping headings and 10 optional LINK dependency instructions. Source dates are
reference information, not dates fabricated for a new project.

Existing task/schedule identities, originals, deadlines and dependencies are not
replaced. Initialization is a preview and explicit addition, not a schedule reset.
Repeated initialization recognizes source keys and conservative legacy matches.
Unscheduled dates are nullable. Project-only edits never alter the master.

Development contained zero schedules, tasks and dependencies before this change.
Preservation is therefore exercised using representative legacy fixtures, not
claimed as a production-data audit. Production has not been queried or modified.

## Database rollout

Changes are additive columns on the existing schedules/tasks/alerts and one
supporting append-only scheduling-event table. Only task planned dates and
fileless-schedule original paths become nullable. No tables or existing rows are
renamed, removed or recreated. The development schema was applied separately;
there is no startup DDL or production migration script.

Before a separately approved publish, inspect the managed Publish schema diff.
Do not choose overwrite production data. No rename is intended. If a rename or
destructive operation is proposed, stop and investigate rather than confirm it.
Use Replit checkpoints for development recovery and the production database's
supported recovery facilities for production. Reverting code alone is not a
database recovery plan. The additional schema is backwards compatible; retain
new scheduling data if restoring the older UI.

## Reminder infrastructure and costs

No new recurring service has been created, and no live email is enabled or sent.
Conditions can be reviewed immediately in the app and persisted using Recalculate
alerts. Saves and review actions also resolve obsolete assigned-person reminders.
Unassigned or unresolved responsible people are surfaced in the project UI, never
used as permission to broadcast to a whole organisation.

An independent finite command is implemented:

```
npm exec tsx scripts/scheduling-reminders.ts -- --org <workspace-id> --project <project-id>
```

It updates persisted in-app reminders without any browser and exits. Omitting
`--project` evaluates projects only in the explicitly provided workspace. It is
not an unauthenticated HTTP endpoint and needs the scheduler's separately scoped
database configuration. Its project lock and unique reminder keys make retries
and overlapping runs safe. It never sends email.

The current Autoscale process cannot guarantee execution while idle. A future
independent Scheduled Deployment (proposed daily at 09:00 Asia/Kolkata) is a
separately billed resource. No fixed price is represented here: the actual
configuration and cost estimate must be presented in the publishing setup and
approved before creating/activating it. The finite command can be tested now
without creating that service. Optional opt-in digest delivery also remains
inactive pending a separate live-notification approval.

## Acceptance review

Review Simple/Detailed edits, rectangular paste, retry/undo, include/exclude,
weekly acknowledgement and completion, original-vs-revised overdue dates,
optional baseline locking, timeline, imports and the seven Excel/PDF reports.
Use development fixtures and never send test reminders to real recipients.
