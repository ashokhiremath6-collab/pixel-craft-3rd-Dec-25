import type { ActivityLog } from "@shared/schema";

export interface ActivityFile { url: string; name: string }
export type ActivityDestination =
  | { kind: "files"; files: ActivityFile[] }
  | { kind: "navigate"; path: string }
  | { kind: "record"; title: string; fields: Array<[string, string]> };

const unavailable = () => new Error("This activity’s original item or file is no longer available, or the older activity did not record its link.");
const id = (value: unknown) => typeof value === "string" && value.trim() ? value : null;
const enc = encodeURIComponent;

async function read(url: string) {
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!res.ok) {
    if (res.status === 401) throw new Error("Please sign in again to open this activity.");
    if (res.status === 403) throw new Error("You do not have access to this activity’s item.");
    if (res.status === 404) throw unavailable();
    throw new Error("Could not open this activity. Please try again.");
  }
  return res.json();
}

// Keep stored file paths on authenticated, same-origin file endpoints.
function storedFile(path: unknown, name: unknown): ActivityFile {
  if (typeof path !== "string") throw unavailable();
  const url = path.startsWith("/") ? path : `/${path}`;
  if (!/^\/(?:objects|uploads)\//.test(url) || url.includes("..") || /[\\\r\n]/.test(url)) throw unavailable();
  return { url, name: id(name) ?? path.split("/").pop() ?? "Attachment" };
}

function filesFrom(rows: any[]): ActivityDestination {
  if (!rows.length) throw unavailable();
  return { kind: "files", files: rows.map(row => storedFile(row.filePath ?? row.objectPath, row.fileName ?? row.originalFileName)) };
}

function record(title: string, data: Record<string, unknown>, labels: Array<[string, string]>): ActivityDestination {
  return {
    kind: "record", title,
    fields: labels.flatMap(([key, label]) => data[key] == null || data[key] === "" ? [] : [[label, String(data[key])] as [string, string]]),
  };
}

/** Resolve the event's actual file/record, never a section landing-page fallback. */
export async function resolveActivityDestination(activity: ActivityLog): Promise<ActivityDestination> {
  const type = activity.activityType;
  const meta = (activity.metadata ?? {}) as Record<string, unknown>;
  const pid = id(activity.projectId) ?? id(meta.projectId);
  const route = (path: string, params: Record<string, string | null>): ActivityDestination => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => { if (value) query.set(key, value); });
    return { kind: "navigate", path: `${path}?${query}` };
  };
  if (type.endsWith("_delete")) throw unavailable();
  if (type.startsWith("invoice_")) {
    const invoiceId = id(meta.invoiceId);
    if (!invoiceId) throw unavailable();
    return { kind: "files", files: [{
      url: `/api/invoices/${enc(invoiceId)}/attachment`,
      name: `${id(meta.vendorName) ?? "Invoice"} - ${activity.fileName ?? "Invoice"}.pdf`,
    }] };
  }
  if (type === "progress_report_create" && id(meta.reportId)) {
    const reports = await read(`/api/progress-reports${pid ? `?projectId=${enc(pid)}` : ""}`);
    const report = reports.find((row: any) => row.id === meta.reportId);
    if (!report) throw unavailable();
    if (report.attachments?.length) {
      return { kind: "files", files: report.attachments.map((attachment: any) => ({
        url: `/api/progress-reports/attachments/${enc(attachment.id)}/download`, name: attachment.fileName,
      })) };
    }
    return record(report.title, report, [
      ["reportDate", "Report date"], ["overallStatus", "Status"], ["summary", "Summary"],
      ["challenges", "Challenges"], ["nextSteps", "Next steps"],
    ]);
  }
  if (type === "chat_message" && pid && id(meta.messageId)) {
    const messages = await read(`/api/projects/${enc(pid)}/messages`);
    const message = messages.find((row: any) => row.id === meta.messageId);
    if (!message) throw unavailable();
    if (message.attachmentPath && message.attachmentName) {
      return { kind: "files", files: [{
        url: `/api/projects/${enc(pid)}/messages/${enc(id(meta.messageId)!)}/attachment`,
        name: message.attachmentName,
      }] };
    }
    return route("/chat", { projectId: pid, messageId: id(meta.messageId) });
  }
  if (type.startsWith("working_drawing_") && id(meta.drawingId)) {
    const drawingId = enc(id(meta.drawingId)!);
    let revisionId = id(meta.revisionId);
    if (!revisionId) {
      const revisions = await read(`/api/working-drawings/${drawingId}/revisions`);
      // Old events did not record a revision ID. Only use an unambiguous match.
      const matches = revisions.filter((revision: any) => revision.fileName === activity.fileName);
      if (matches.length !== 1) throw unavailable();
      revisionId = matches[0].id;
    }
    const file = await read(`/api/working-drawings/${drawingId}/view-url/${enc(revisionId!)}`);
    return { kind: "files", files: [{ url: file.url, name: file.shareFileName ?? file.fileName }] };
  }
  // These events identify the stored upload, not merely the current/latest version.
  if (activity.filePath && !type.startsWith("works_order_")) return { kind: "files", files: [storedFile(activity.filePath, activity.fileName)] };

  const moodboardId = id(meta.moodboardId);
  if (moodboardId && /^(moodboard|render|working_drawing)_/.test(type)) {
    return filesFrom([await read(`/api/moodboards/${enc(moodboardId)}`)]);
  }
  if (type.startsWith("floor_plan_") && id(meta.floorPlanId)) {
    return filesFrom([await read(`/api/floor-plans/${enc(id(meta.floorPlanId)!)}`)]);
  }
  if ((type.startsWith("task_") || type === "schedule") && pid && id(meta.taskId)) {
    return route("/gantt", { projectId: pid, taskId: id(meta.taskId) });
  }
  if (type.startsWith("schedule_") && id(meta.scheduleId)) {
    return { kind: "files", files: [{
      url: `/api/schedules/${enc(id(meta.scheduleId)!)}/download-original`,
      name: activity.fileName ?? "Schedule.xlsx",
    }] };
  }
  if (/^(quote|boq)_/.test(type) && id(meta.projectVendorId)) {
    const rows = await read(`/api/project-vendors/${enc(id(meta.projectVendorId)!)}/files`);
    const matches = rows.filter((file: any) => file.fileName === activity.fileName);
    if (matches.length !== 1) throw unavailable();
    return filesFrom(matches);
  }
  if (type.startsWith("works_order_template_") && id(meta.templateId)) {
    const template = await read(`/api/works-order-templates/${enc(id(meta.templateId)!)}`);
    if (template.objectPath) return filesFrom([template]);
    return record(template.name, template, [["name", "Name"], ["content", "Content"], ["description", "Description"]]);
  }
  if (type.startsWith("works_order_") && id(meta.worksOrderId)) {
    const orderId = enc(id(meta.worksOrderId)!);
    const order = await read(`/api/works-orders/${orderId}`);
    const files = await read(`/api/works-orders/${orderId}/files`);
    if (files.length) return filesFrom(files);
    return record(order.orderNumber, order, [
      ["orderNumber", "Order number"], ["title", "Title"], ["status", "Status"],
      ["scope", "Scope"], ["totalValue", "Total value"], ["paymentTerms", "Payment terms"],
      ["startDate", "Start date"], ["completionDate", "Completion date"], ["voidReason", "Void reason"],
    ]);
  }
  if (type.startsWith("catalogue_") && id(meta.catalogueItemId)) {
    const items = await read("/api/catalogue");
    const item = items.find((row: any) => row.id === meta.catalogueItemId);
    if (!item) throw unavailable();
    if (item.filePath) return filesFrom([item]);
    return record(item.name ?? activity.fileName ?? "Catalogue item", item, [
      ["name", "Name"], ["brand", "Brand"], ["description", "Description"], ["category", "Category"],
    ]);
  }
  if (type.startsWith("specification_") && id(meta.specificationId)) {
    const rows = await read("/api/specifications");
    const spec = rows.find((row: any) => row.id === meta.specificationId);
    if (!spec) throw unavailable();
    return filesFrom([spec]);
  }
  if (type.startsWith("meeting_minutes_") && id(meta.momId)) {
    const rows = await read(`/api/meeting-minutes${pid ? `?projectId=${enc(pid)}` : ""}`);
    const minutes = rows.find((row: any) => row.id === meta.momId);
    if (!minutes) throw unavailable();
    return filesFrom([minutes]);
  }
  if (type === "vendor_payment" && id(meta.vendorId)) {
    const vendorId = enc(id(meta.vendorId)!);
    const payments = await read(`/api/vendors/${vendorId}/payments${pid ? `?projectId=${enc(pid)}` : ""}`);
    const paymentId = id(meta.paymentId);
    if (!paymentId) return record(`Payment import — ${id(meta.vendorName) ?? "vendor"}`, meta, [
      ["vendorName", "Vendor"], ["sourceFileName", "Source file"],
      ["importedCount", "Payments imported"], ["skippedCount", "Rows skipped"],
    ]);
    const payment = payments.find((row: any) => row.id === paymentId);
    if (!payment) throw unavailable();
    if (payment.attachmentPath) return { kind: "files", files: [storedFile(payment.attachmentPath, payment.attachmentName)] };
    return record(`Payment to ${id(meta.vendorName) ?? "vendor"}`, payment, [
      ["amount", "Amount (₹)"], ["paymentDate", "Payment date"], ["paymentMethod", "Payment method"],
      ["paymentReference", "Reference"], ["notes", "Notes"],
    ]);
  }
  if (type.startsWith("vendor_") && id(meta.vendorId)) {
    const vendor = await read(`/api/vendors/${enc(id(meta.vendorId)!)}`);
    return record(vendor.name, vendor, [
      ["name", "Vendor"], ["category", "Category"], ["contactPerson", "Contact person"],
      ["phone", "Phone"], ["email", "Email"], ["address", "Address"], ["notes", "Notes"],
    ]);
  }
  throw unavailable();
}
