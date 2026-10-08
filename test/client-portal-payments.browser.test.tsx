// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PaymentsSummaryTab, VendorLedgerTab } from "../client/src/pages/ClientPortalApp";

const auth = vi.hoisted(() => ({ user: { id: "client", orgId: "workspace-a", role: "client" } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: auth.user }) }));
vi.mock("@/components/FileViewerModal", () => ({ FileViewerModal: () => null }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: any) => (
    <select aria-label="Vendor" value={value} onChange={event => onValueChange(event.target.value)}>
      <option value="">Select a vendor</option>{children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ children, value }: any) => <option value={value}>{children}</option>,
}));

let client: QueryClient;
let fetchMock: ReturnType<typeof vi.fn>;
const payment = (reference: string, amount: string) => ({
  id: reference, vendorId: "vendor", vendorName: "Shared Contractor",
  paymentDate: "2026-01-01", paymentReference: reference, amount, paymentMethod: "bank_transfer",
});

beforeEach(() => {
  auth.user.orgId = "workspace-a";
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  fetchMock = vi.fn(async (url: string) => {
    const isA = url.includes("/project-a/");
    if (url.endsWith("/vendors-for-ledger")) {
      return new Response(JSON.stringify([{ id: "vendor", name: "Shared Contractor" }]));
    }
    if (url.includes("/vendor-ledger/")) {
      return new Response(JSON.stringify({
        invoices: [{ id: "invoice", invoiceNumber: "Project invoice", invoiceDate: "2026-01-01", description: "Work", amount: "250" }],
        payments: [payment(isA ? "selected-project-payment" : "other-project-payment", isA ? "100" : "900")],
      }));
    }
    return new Response(JSON.stringify([payment(isA ? "selected-project-payment" : "other-project-payment", isA ? "100" : "900")]));
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

const wrap = (content: React.ReactNode) => <QueryClientProvider client={client}>{content}</QueryClientProvider>;

describe("Client portal project payment consumers", () => {
  it("replaces the payment summary when the selected project changes", async () => {
    const view = render(wrap(<PaymentsSummaryTab projectId="project-a" />));
    expect(await screen.findAllByText("₹100.00")).toHaveLength(2);
    view.rerender(wrap(<PaymentsSummaryTab projectId="project-b" />));
    expect(screen.queryAllByText("₹100.00")).toHaveLength(0);
    expect(await screen.findAllByText("₹900.00")).toHaveLength(2);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/client-portal/project-a/payments-summary", "/api/client-portal/project-b/payments-summary",
    ]);
  });

  it("replaces ledger entries and totals when the selected project changes", async () => {
    const view = render(wrap(<VendorLedgerTab projectId="project-a" />));
    await screen.findByText("Shared Contractor");
    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "vendor" } });
    await screen.findByText("selected-project-payment");
    expect(screen.queryByText("other-project-payment")).toBeNull();
    view.rerender(wrap(<VendorLedgerTab projectId="project-b" />));
    expect(screen.queryByText("selected-project-payment")).toBeNull();
    await screen.findByText("other-project-payment");
    expect(screen.queryAllByText("₹100.00")).toHaveLength(0);
  });

  it("does not reuse cached payment data after a workspace change", async () => {
    const view = render(wrap(<PaymentsSummaryTab projectId="project-a" />));
    await screen.findAllByText("₹100.00");
    auth.user.orgId = "workspace-b";
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: "Access denied" }), { status: 403 }));
    view.rerender(wrap(<PaymentsSummaryTab projectId="project-a" />));
    expect(screen.queryAllByText("₹100.00")).toHaveLength(0);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows an error rather than totals when summary access is denied", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: "Access denied" }), { status: 403 }));
    render(wrap(<PaymentsSummaryTab projectId="project-a" />));
    expect((await screen.findByRole("alert")).textContent).toContain("Unable to load payments");
    expect(screen.queryByText("Total Payments")).toBeNull();
  });

  it("shows an error rather than an empty ledger when vendor access is denied", async () => {
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string) => url.includes("/vendor-ledger/")
      ? new Response(JSON.stringify({ error: "Access denied" }), { status: 403 })
      : original(url));
    render(wrap(<VendorLedgerTab projectId="project-a" />));
    await screen.findByText("Shared Contractor");
    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "vendor" } });
    expect((await screen.findByRole("alert")).textContent).toContain("Unable to load the ledger");
    expect(screen.queryByText("Total Payments")).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
