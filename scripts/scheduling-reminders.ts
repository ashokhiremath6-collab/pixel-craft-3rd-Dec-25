/**
 * Independent, finite reminder command. NOT scheduled or activated by implementation.
 * Future approved scheduler command:
 * npm exec tsx scripts/scheduling-reminders.ts -- --org <id> --project <id>
 * Uses the scheduler's explicitly configured database; never accepts an HTTP caller or sends email.
 */
import { and, eq } from "drizzle-orm";
import { db, pool } from "../server/db";
import { projects } from "../shared/schema";
import { refreshScheduleAlerts } from "../server/scheduling/service";
const args = process.argv.slice(2);
const orgId = args[args.indexOf("--org") + 1];
const projectId = args[args.indexOf("--project") + 1];
try {
  if (!args.includes("--org") || !orgId || orgId.startsWith("--")) throw new Error("An explicit --org is required.");
  const selected = await db.select({ id: projects.id }).from(projects).where(
    args.includes("--project") ? and(eq(projects.orgId, orgId), eq(projects.id, projectId)) : eq(projects.orgId, orgId),
  );
  for (const project of selected) await refreshScheduleAlerts({ orgId, projectId: project.id, userId: "scheduled-reminder", role: "system" });
  console.log(`Evaluated in-app scheduling alerts for ${selected.length} project(s). No email was sent.`);
} catch (error: any) {
  console.error(error.message);
  process.exitCode = 1;
} finally { await pool.end(); }
