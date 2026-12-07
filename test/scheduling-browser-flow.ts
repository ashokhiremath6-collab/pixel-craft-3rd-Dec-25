// Development-only signed-in acceptance journey. Seed with scheduling-browser-fixture.ts first.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright-core";
import { addDays } from "../shared/scheduling";
if (process.env.RUN_SCHEDULING_INTEGRATION !== "1") throw new Error("Set RUN_SCHEDULING_INTEGRATION=1 against development only.");
const fixture = JSON.parse(await fs.readFile("/tmp/scheduling-browser-fixture.json", "utf8"));
const directory = "generated-artifacts/scheduling-verification";
await fs.mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const page = await browser.newPage({ baseURL: `https://${process.env.REPLIT_DEV_DOMAIN}`, viewport: { width: 1500, height: 980 }, acceptDownloads: true });
page.setDefaultTimeout(20000);
const errors: string[] = [];
page.on("pageerror", error => errors.push(error.message));
const api = `/api/scheduling/${fixture.projectId}`;
const read = async () => {
  const response = await page.request.get(api);
  assert.equal(response.status(), 200);
  return response.json();
};
const waitSave = () => page.waitForResponse(r => new URL(r.url()).pathname === `${api}/tasks` && r.request().method() === "PATCH");
try {
  const login = await page.request.post("/api/auth/login", { data: { email: fixture.email, password: fixture.password } });
  assert.equal(login.status(), 200, "Normal password sign-in must succeed.");
  await page.goto(`/gantt-chart?projectId=${fixture.projectId}`);
  await page.getByRole("heading", { name: "Project scheduling", exact: true }).waitFor();
  let workspace = await read();
  assert.equal(workspace.tasks.length, 249);
  if (!process.argv.includes("--resume-review")) {
  const work = workspace.tasks.find((r: any) => r.rowKind === "task");
  await page.getByRole("button", { name: "Simple", exact: true }).waitFor();
  assert.equal(await page.locator(".sched-grid thead th").count(), 7);
  const saved = waitSave();
  await page.getByLabel(`${work.name} Remarks`, { exact: true }).fill("Reviewed in development");
  await page.getByRole("button", { name: "Detailed", exact: true }).click();
  assert.equal(await page.getByLabel(`${work.name} Remarks`, { exact: true }).inputValue(), "Reviewed in development");
  assert.equal((await saved).status(), 200);
  await page.reload();
  await page.getByLabel(`${work.name} Remarks`, { exact: true }).waitFor();
  assert.equal(await page.getByLabel(`${work.name} Remarks`, { exact: true }).inputValue(), "Reviewed in development");
  await page.screenshot({ path: `${directory}/simple-view.png` });

  // Exercise rectangular paste against actual displayed rows, with human status labels.
  const second = workspace.tasks.filter((r: any) => r.rowKind === "task")[1];
  const pasteSave = waitSave();
  await page.getByLabel(`${second.name} Planned start`, { exact: true }).evaluate((element, today) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", `${today}\t${today}\tIn Progress\t25`);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, workspace.today);
  assert.equal((await pasteSave).status(), 200);
  workspace = await read();
  assert.equal(workspace.tasks.find((r: any) => r.id === second.id).progressPercentage, "25.00");
  await page.getByRole("button", { name: "Detailed", exact: true }).click();
  assert.equal(await page.locator(".sched-grid thead th").count(), 17);
  await page.screenshot({ path: `${directory}/detailed-view.png` });
  await page.getByRole("button", { name: "Quick Update", exact: false }).click();
  const forecastSave = waitSave();
  await page.getByLabel(`${work.name} expected completion`, { exact: true }).fill(addDays(workspace.today, 20));
  assert.equal((await forecastSave).status(), 200);
  const afterForecast = await read();
  assert.equal(afterForecast.tasks.find((r: any) => r.id === work.id).endDate, work.endDate);
  assert.equal(afterForecast.tasks.find((r: any) => r.id === work.id).revisedExpectedDate, addDays(workspace.today, 20));
  await page.screenshot({ path: `${directory}/weekly-review.png` });

  await page.getByRole("button", { name: "Alerts", exact: true }).click();
  await page.getByRole("heading", { name: "Attention needed", exact: true }).waitFor();
  assert.ok(await page.locator(".sched-alert-metric").filter({ hasText: "Overdue" }).count());
  assert.ok(await page.locator(".sched-alert-metric").filter({ hasText: "Due within 15 days" }).count());
  await page.screenshot({ path: `${directory}/alerts.png` });

  await page.getByRole("button", { name: "Quick Update", exact: false }).click();
  assert.ok(await page.getByRole("button", { name: "Complete review", exact: true }).isDisabled());
  const acknowledgement = page.waitForResponse(r => new URL(r.url()).pathname === `${api}/review/ack`);
  await page.getByRole("button", { name: "Acknowledge remaining", exact: true }).click();
  assert.equal((await acknowledgement).status(), 200);
  await page.getByRole("button", { name: "Complete review", exact: true }).waitFor({ state: "visible" });
  const reviewResponse = page.waitForResponse(r => new URL(r.url()).pathname === `${api}/review/complete`);
  await page.getByRole("button", { name: "Complete review", exact: true }).click();
  assert.equal((await reviewResponse).status(), 200);
  workspace = await read();
  assert.equal(workspace.review.remainingIds.length, 0);
  assert.ok(workspace.schedules[0].lastReviewAt);
  } else {
    assert.equal(workspace.review.remainingIds.length, 0, "A completed review must remain complete until the next review window.");
    assert.ok(workspace.schedules[0].lastReviewAt);
    await page.getByRole("button", { name: "Quick Update", exact: false }).click();
    await page.screenshot({ path: `${directory}/review-completed.png` });
    await page.getByRole("button", { name: "Schedule", exact: true }).click();
    await page.screenshot({ path: `${directory}/simple-view.png` });
    await page.getByRole("button", { name: "Quick Update", exact: false }).click();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("heading", { name: "Quick update", exact: true }).scrollIntoViewIfNeeded();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), "Mobile document must not overflow horizontally.");
  await page.screenshot({ path: `${directory}/mobile-review.png` });
  await page.locator(".sched-review-item").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${directory}/mobile-controls.png` });
  await page.setViewportSize({ width: 1500, height: 980 });
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await page.getByRole("heading", { name: "Project timeline", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${directory}/timeline.png` });
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("heading", { name: "Where the work stands", exact: true }).waitFor();
  await page.screenshot({ path: `${directory}/overview.png` });
  assert.deepEqual(errors, []);
  console.log("Signed-in scheduling journey passed: shared drafts, persistence, atomic paste, six/sixteen columns, forecast preserving overdue commitment, weekly acknowledge/complete, alerts, timeline and mobile.");
} catch (error) {
  await page.screenshot({ path: `${directory}/failure.png` }).catch(() => {});
  console.error("Scheduling browser route at failure:", new URL(page.url()).pathname);
  throw error;
} finally { await browser.close(); }
