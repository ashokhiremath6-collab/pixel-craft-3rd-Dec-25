// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Dashboard from "../client/src/components/Dashboard";
import type { ActivityLog } from "../shared/schema";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/FileViewerModal", () => ({
  FileViewerModal: ({ isOpen, fileUrl, fileName, onClose }: any) => isOpen ? (
    <div role="dialog" aria-label="Invoice preview">
      <span>{fileName}</span><a href={fileUrl}>Invoice attachment</a>
      <button onClick={onClose}>Close invoice</button>
    </div>
  ) : null,
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

function setup(activityType = "invoice_create", metadata: Record<string, unknown> = { invoiceId: "invoice-123", vendorName: "Modern Ceramics" }) {
  const navigate = vi.fn();
  const activity = {
    id: "activity-1", activityType, metadata, fileName: "INV-003",
    createdAt: new Date(), projectId: null, userName: "Designer",
  } as ActivityLog;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Dashboard vendors={[]} projects={[]} recentQuotations={[]} activities={[activity]} onNavigate={navigate} />
    </QueryClientProvider>,
  );
  return navigate;
}

describe("dashboard invoice activities", () => {
  it("opens the uploaded invoice instead of navigating to Accounts", async () => {
    const navigate = setup();
    fireEvent.click(screen.getByRole("button", { name: /Modern Ceramics/ }));
    expect(await screen.findByRole("dialog", { name: "Invoice preview" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invoice attachment" }).getAttribute("href"))
      .toBe("/api/invoices/invoice-123/attachment");
    expect(screen.getByText("Modern Ceramics - INV-003.pdf")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close invoice" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["Enter", " "])("opens updated invoices with the %s key", async (key) => {
    const navigate = setup("invoice_update", { invoiceId: "updated-invoice", vendorName: "Modern Ceramics" });
    fireEvent.keyDown(screen.getByRole("button", { name: /Modern Ceramics/ }), { key });
    expect((await screen.findByRole("link", { name: "Invoice attachment" })).getAttribute("href"))
      .toBe("/api/invoices/updated-invoice/attachment");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("explains a missing original link instead of opening an unrelated Accounts screen", async () => {
    const navigate = setup("invoice_create", { vendorName: "Modern Ceramics" });
    fireEvent.click(screen.getByRole("button", { name: /Modern Ceramics/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not open activity" })));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("clicking the quotation filename opens its exact uploaded file", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => [
      { fileName: "INV-003", filePath: "/objects/original-quote" },
    ] }));
    const navigate = setup("quote_upload", { projectVendorId: "quote" });
    fireEvent.click(screen.getByTestId("text-filename-activity-1"));
    expect((await screen.findByRole("link", { name: "Invoice attachment" })).getAttribute("href"))
      .toBe("/objects/original-quote");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("lets the user choose a particular attachment from a multi-file activity", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ orderNumber: "WO-1" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => [
        { filePath: "/objects/one", fileName: "One.pdf" },
        { filePath: "/objects/two", fileName: "Two.pdf" },
      ] }));
    const navigate = setup("works_order_create", { worksOrderId: "order", orderNumber: "WO-1" });
    fireEvent.click(screen.getByTestId("activity-activity-1"));
    fireEvent.click(await screen.findByRole("button", { name: "Two.pdf" }));
    expect((await screen.findByRole("link", { name: "Invoice attachment" })).getAttribute("href")).toBe("/objects/two");
    expect(navigate).not.toHaveBeenCalled();
  });
});
