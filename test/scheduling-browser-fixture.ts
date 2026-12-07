// Explicit development-only fixture for signed-in scheduling acceptance checks.
// It never changes existing workspaces or sends email. Remove with --cleanup.
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { and, eq, inArray } from "drizzle-orm";
import { db, pool } from "../server/db";
import { organisations, projects, users, userRoles, projectSchedules, tasks, taskAlerts, taskDependencies, schedulingEvents } from "../shared/schema";
import { initializeSchedule } from "../server/scheduling/service";
import { addDays, scheduleToday } from "../shared/scheduling";
const path = "/tmp/scheduling-browser-fixture.json";
try {
  if (process.argv.includes("--cleanup")) {
    const fixture = JSON.parse(fs.readFileSync(path, "utf8"));
    const ids = (await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, fixture.projectId))).map(r => r.id);
    await db.delete(taskAlerts).where(inArray(taskAlerts.taskId, ids));
    await db.delete(taskDependencies).where(inArray(taskDependencies.fromTaskId, ids));
    await db.delete(schedulingEvents).where(eq(schedulingEvents.projectId, fixture.projectId));
    await db.delete(tasks).where(eq(tasks.projectId, fixture.projectId));
    await db.delete(projectSchedules).where(eq(projectSchedules.projectId, fixture.projectId));
    await db.delete(projects).where(eq(projects.id, fixture.projectId));
    await db.delete(userRoles).where(eq(userRoles.userId, fixture.userId));
    await db.delete(users).where(eq(users.id, fixture.userId));
    await db.delete(organisations).where(eq(organisations.id, fixture.orgId));
    fs.unlinkSync(path);
    console.log("Removed isolated scheduling review fixture.");
  } else {
    const key = randomUUID();
    const orgId = randomUUID(), projectId = randomUUID(), userId = randomUUID();
    const email = `schedule-qa-${key}@example.invalid`, password = randomUUID();
    await db.insert(organisations).values({ id: orgId, slug: `schedule-qa-${key}`, name: "Scheduling review demo", plan: "pro", planStatus: "active" });
    await db.insert(users).values({
      id: userId, orgId, email, firstName: "Schedule", lastName: "Reviewer", passwordHash: await bcrypt.hash(password, 10),
      emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(),
    });
    await db.insert(userRoles).values({ userId, orgId, role: "admin" });
    await db.insert(projects).values({ id: projectId, orgId, projectName: "Scheduling acceptance demo", clientName: "Development fixture", startDate: scheduleToday() });
    await initializeSchedule({ orgId, projectId, userId, role: "admin" }, true);
    const rows = await db.select().from(tasks).where(and(eq(tasks.projectId, projectId), eq(tasks.rowKind, "task"))).orderBy(tasks.rowIndex);
    const today = scheduleToday();
    await db.update(projectSchedules).set({ uploadedAt: new Date(Date.now() - 8 * 86400000) }).where(eq(projectSchedules.projectId, projectId));
    for (const [index, row] of rows.slice(0, 5).entries()) {
      await db.update(tasks).set({
        startDate: addDays(today, -10 + index), endDate: addDays(today, index === 0 ? -2 : index === 1 ? 4 : 15),
        status: index === 2 ? "completed" : index === 3 ? "on_hold" : "not_started",
        progressPercentage: index === 2 ? "100" : "0", actualCompletionDate: index === 2 ? today : null,
        lastStatusAt: new Date(Date.now() - 9 * 86400000), createdAt: new Date(Date.now() - 12 * 86400000),
        assignedTo: userId, owner: "Schedule Reviewer",
      }).where(eq(tasks.id, row.id));
    }
    fs.writeFileSync(path, JSON.stringify({ orgId, projectId, userId, email, password }), { mode: 0o600 });
    console.log("Created isolated development-only scheduling review fixture. Test access is in the temporary fixture file.");
  }
} finally { await pool.end(); }
