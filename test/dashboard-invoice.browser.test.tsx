// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Dashboard from "../client/src/components/Dashboard";
import type { ActivityLog } from "../shared/schema";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/FileViewerModal", () => ({
  FileViewerModal: ({ isOpen, fileUrl, fileName, onClose }: any) => isOpen ? (
    <div role="dialog" aria-label="Invoice preview">
      <span>{fileName}</span><a href={fileUrl}>Invoice attachment</a>
      <button onClick={onClose}>Close invoice</button>
    </div>
  ) : null,
}));

afterEach(cleanup);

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
  it("opens the uploaded invoice instead of navigating to Accounts", () => {
    const navigate = setup();
    fireEvent.click(screen.getByRole("button", { name: /Modern Ceramics/ }));
    expect(screen.getByRole("dialog", { name: "Invoice preview" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invoice attachment" }).getAttribute("href"))
      .toBe("/api/invoices/invoice-123/attachment");
    expect(screen.getByText("Modern Ceramics - INV-003.pdf")).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close invoice" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["Enter", " "])("opens updated invoices with the %s key", (key) => {
    const navigate = setup("invoice_update", { invoiceId: "updated-invoice", vendorName: "Modern Ceramics" });
    fireEvent.keyDown(screen.getByRole("button", { name: /Modern Ceramics/ }), { key });
    expect(screen.getByRole("link", { name: "Invoice attachment" }).getAttribute("href"))
      .toBe("/api/invoices/updated-invoice/attachment");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("keeps Accounts as the fallback for old activities without an invoice ID", () => {
    const navigate = setup("invoice_create", { vendorName: "Modern Ceramics" });
    fireEvent.click(screen.getByRole("button", { name: /Modern Ceramics/ }));
    expect(navigate).toHaveBeenCalledWith("/accounts");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
