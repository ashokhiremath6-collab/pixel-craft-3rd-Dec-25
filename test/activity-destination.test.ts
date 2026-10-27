import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivityLog } from "../shared/schema";
import { resolveActivityDestination } from "../client/src/lib/activityDestination";

const activity = (activityType: string, metadata: Record<string, unknown> = {}, extra = {}) =>
  ({ id: "event", activityType, metadata, projectId: "project", fileName: "Original.pdf", ...extra }) as ActivityLog;
const response = (data: unknown, status = 200) => ({ ok: status === 200, status, json: async () => data });
function replies(...data: unknown[]) {
  const fetcher = vi.fn();
  data.forEach(value => fetcher.mockResolvedValueOnce(response(value)));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
afterEach(() => vi.unstubAllGlobals());

describe("exact dashboard activity destinations", () => {
  it.each(["quote_upload", "boq_upload", "specification_upload", "meeting_minutes_upload", "catalogue_upload", "catalogue_update"])(
    "%s opens the event's original file, not a section or a newer upload", async type => {
      const fetcher = replies();
      expect(await resolveActivityDestination(activity(type, {}, { filePath: "/objects/original-version" })))
        .toEqual({ kind: "files", files: [{ url: "/objects/original-version", name: "Original.pdf" }] });
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it.each(["moodboard_upload", "render_upload", "working_drawing_upload"])(
    "%s resolves legacy moodboard files by the exact stored ID", async type => {
      const fetcher = replies({ filePath: "/objects/selected", fileName: "Selected.jpg" });
      expect(await resolveActivityDestination(activity(type, { moodboardId: "selected" })))
        .toMatchObject({ kind: "files", files: [{ url: "/objects/selected", name: "Selected.jpg" }] });
      expect(fetcher).toHaveBeenCalledWith("/api/moodboards/selected", expect.objectContaining({ credentials: "include" }));
    },
  );
  it("opens the selected floor plan", async () => {
    const fetcher = replies({ filePath: "uploads/floor-plans/plan.pdf", fileName: "Plan.pdf" });
    expect(await resolveActivityDestination(activity("floor_plan_upload", { floorPlanId: "plan" })))
      .toMatchObject({ files: [{ url: "/uploads/floor-plans/plan.pdf" }] });
    expect(fetcher.mock.calls[0][0]).toBe("/api/floor-plans/plan");
  });
  it.each(["working", "concept", "permission"])("opens the recorded %s drawing revision, not the latest", async drawingType => {
    const fetcher = replies({ url: "https://signed.example/original", shareFileName: "Rev A.pdf" });
    expect(await resolveActivityDestination(activity("working_drawing_upload", { drawingId: "drawing", revisionId: "rev-A", drawingType })))
      .toMatchObject({ files: [{ url: "https://signed.example/original", name: "Rev A.pdf" }] });
    expect(fetcher.mock.calls[0][0]).toBe("/api/working-drawings/drawing/view-url/rev-A");
  });
  it("resolves an old drawing event only when its original filename matches one revision", async () => {
    replies([{ id: "old", fileName: "Original.pdf" }, { id: "new", fileName: "New.pdf" }], { url: "https://signed.example/old", fileName: "Original.pdf" });
    expect(await resolveActivityDestination(activity("working_drawing_upload", { drawingId: "drawing" })))
      .toMatchObject({ files: [{ url: "https://signed.example/old" }] });
  });
  it("does not guess which of two same-named drawing revisions was uploaded", async () => {
    replies([{ id: "old", fileName: "Original.pdf" }, { id: "new", fileName: "Original.pdf" }]);
    await expect(resolveActivityDestination(activity("working_drawing_upload", { drawingId: "drawing" }))).rejects.toThrow("original item");
  });
  it("shows all files for the exact works order", async () => {
    const fetcher = replies({ id: "order", orderNumber: "WO-1" }, [
      { filePath: "/objects/one", fileName: "One.pdf" }, { filePath: "/objects/two", fileName: "Two.pdf" },
    ]);
    expect(await resolveActivityDestination(activity("works_order_create", { worksOrderId: "order" }, { filePath: "/objects/one" })))
      .toMatchObject({ kind: "files", files: [{ name: "One.pdf" }, { name: "Two.pdf" }] });
    expect(fetcher.mock.calls.map(call => call[0])).toEqual(["/api/works-orders/order", "/api/works-orders/order/files"]);
  });
  it("shows the specific works-order record if no file was attached", async () => {
    replies({ orderNumber: "WO-1", scope: "Roof repairs", status: "sent" }, []);
    expect(await resolveActivityDestination(activity("works_order_send", { worksOrderId: "order" })))
      .toMatchObject({ kind: "record", title: "WO-1", fields: expect.arrayContaining([["Scope", "Roof repairs"]]) });
  });
  it("opens an imported template's original file", async () => {
    replies({ objectPath: "/objects/template", originalFileName: "Terms.docx" });
    expect(await resolveActivityDestination(activity("works_order_template_create", { templateId: "template" })))
      .toMatchObject({ files: [{ url: "/objects/template", name: "Terms.docx" }] });
  });
  it("opens the selected report's attachments, excluding files from other reports", async () => {
    replies([{ id: "other", attachments: [{ id: "wrong", fileName: "Wrong.pdf" }] }, {
      id: "selected", attachments: [{ id: "right", fileName: "Report.pdf" }],
    }]);
    expect(await resolveActivityDestination(activity("progress_report_create", { reportId: "selected" })))
      .toEqual({ kind: "files", files: [{ url: "/api/progress-reports/attachments/right/download", name: "Report.pdf" }] });
  });
  it("shows the selected report itself when it has no attachments", async () => {
    replies([{ id: "report", title: "Week 6", summary: "Roofing completed", attachments: [] }]);
    expect(await resolveActivityDestination(activity("progress_report_create", { reportId: "report" })))
      .toMatchObject({ kind: "record", title: "Week 6", fields: [["Summary", "Roofing completed"]] });
  });
  it("opens the exact chat attachment through its authorized endpoint", async () => {
    replies([{ id: "message", attachmentPath: "/private/path", attachmentName: "Plan.pdf" }]);
    expect(await resolveActivityDestination(activity("chat_message", { messageId: "message" })))
      .toEqual({ kind: "files", files: [{ url: "/api/projects/project/messages/message/attachment", name: "Plan.pdf" }] });
  });
  it("links to the exact message and project when there is no attachment", async () => {
    replies([{ id: "message" }]);
    expect(await resolveActivityDestination(activity("chat_message", { messageId: "message" })))
      .toEqual({ kind: "navigate", path: "/chat?projectId=project&messageId=message" });
  });
  it("opens the original schedule file", async () => {
    expect(await resolveActivityDestination(activity("schedule_reimport", { scheduleId: "schedule" })))
      .toMatchObject({ files: [{ url: "/api/schedules/schedule/download-original" }] });
  });
  it("links schedule date changes to the exact task", async () => {
    expect(await resolveActivityDestination(activity("schedule", { taskId: "task" })))
      .toEqual({ kind: "navigate", path: "/gantt?projectId=project&taskId=task" });
  });
  it("shows the specific vendor's details", async () => {
    replies({ name: "Vendor", phone: "12345" });
    expect(await resolveActivityDestination(activity("vendor_update", { vendorId: "vendor" })))
      .toMatchObject({ kind: "record", title: "Vendor", fields: expect.arrayContaining([["Phone", "12345"]]) });
  });
  it("shows the exact payment, not a different payment to the same vendor", async () => {
    replies([{ id: "wrong", amount: "100" }, { id: "payment", amount: "500", paymentReference: "UTR" }]);
    expect(await resolveActivityDestination(activity("vendor_payment", { vendorId: "vendor", paymentId: "payment", vendorName: "Vendor" })))
      .toMatchObject({ kind: "record", fields: expect.arrayContaining([["Amount (₹)", "500"], ["Reference", "UTR"]]) });
  });
  it("shows payment-import activity details when no individual payment was recorded", async () => {
    replies([]);
    expect(await resolveActivityDestination(activity("vendor_payment", { vendorId: "vendor", vendorName: "Vendor", importedCount: 4, sourceFileName: "Payments.xlsx" })))
      .toMatchObject({ kind: "record", fields: expect.arrayContaining([["Payments imported", "4"], ["Source file", "Payments.xlsx"]]) });
  });
  it("opens payment proof when the payment has an attachment", async () => {
    replies([{ id: "payment", attachmentPath: "/objects/proof", attachmentName: "Receipt.pdf" }]);
    expect(await resolveActivityDestination(activity("vendor_payment", { vendorId: "vendor", paymentId: "payment" })))
      .toMatchObject({ files: [{ url: "/objects/proof", name: "Receipt.pdf" }] });
  });
  it.each([401, 403, 404, 500])("reports a %s without navigating to a generic page", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({}, status)));
    await expect(resolveActivityDestination(activity("floor_plan_upload", { floorPlanId: "missing" }))).rejects.toThrow();
  });
  it.each(["https://other.example/file.pdf", "//other.example/file.pdf", "/objects/../private", "javascript:alert(1)"])(
    "does not turn an unsafe stored path into a link: %s", async filePath => {
      await expect(resolveActivityDestination(activity("quote_upload", {}, { filePath }))).rejects.toThrow();
    },
  );
  it("does not substitute a newer quote when the original cannot be matched", async () => {
    replies([{ fileName: "New.pdf", filePath: "/objects/new" }]);
    await expect(resolveActivityDestination(activity("quote_upload", { projectVendorId: "quote" }))).rejects.toThrow("original item");
  });
  it("does not invent a destination for an unlinked old event", async () => {
    await expect(resolveActivityDestination(activity("unknown_activity"))).rejects.toThrow("older activity");
  });
});
