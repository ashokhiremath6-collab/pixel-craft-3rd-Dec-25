// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({
  role: "admin",
  navigate: vi.fn(),
  refetch: vi.fn(),
  error: false,
  accounting: {} as any,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: state.role } }) }));
vi.mock("wouter", () => ({ useLocation: () => ["/project-cost", state.navigate] }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: vi.fn(), queryClient: { invalidateQueries: vi.fn() } }));
vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => {
    if (queryKey[0] === "/api/vendor-categories/tree") return {
      data: [{ id: "civil", name: "Civil", parentId: null }], isLoading: false,
    };
    if (queryKey[0] === "/api/quotations") return {
      data: { projects: [{ id: "delville", projectName: "Delville", clientName: "Client" }], quotations: {} },
      isLoading: false,
    };
    if (queryKey[0] === "/api/project-cost") return {
      data: state.error ? undefined : state.accounting,
      isLoading: false, isSuccess: !state.error, isError: state.error,
      error: state.error ? new Error("Accounting failed") : null,
      refetch: state.refetch,
    };
    return { data: [], isLoading: false };
  },
}));

import ProjectCostPage from "../client/src/pages/ProjectCostPage";

describe("project cost paid amounts and invoice reminders", () => {
  beforeEach(() => {
    state.role = "admin";
    state.error = false;
    state.navigate.mockClear();
    state.refetch.mockClear();
    state.accounting = {
      paymentsByCategory: [
        { categoryName: "Civil", totalPaid: 21800000, totalAccountedCost: 21800000,
          vendorNames: ["Contractor"], missingInvoiceVendors: [
            { vendorId: "contractor", vendorName: "Contractor", paidAmount: 21800000, invoicedAmount: 0, uncoveredAmount: 21800000 },
          ] },
        { categoryName: "Landscaping", totalPaid: 100000, totalAccountedCost: 100000,
          vendorNames: ["Nursery"], missingInvoiceVendors: [] },
      ],
      invoicesByCategory: [],
    };
  });
  afterEach(cleanup);

  function openProject() {
    const view = render(<ProjectCostPage />);
    fireEvent.click(screen.getByText("Delville"));
    return view;
  }

  it("shows paid totals, accounting-only categories, and upload links without any quote or invoice", () => {
    openProject();
    expect(screen.getAllByText("219.00 lacs").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Total paid")).toBeTruthy();
    const row = screen.getByText("Landscaping").closest("tr")!;
    expect(within(row).getByText("Nursery")).toBeTruthy();
    expect(within(row).getAllByText("1.00 lacs")).toHaveLength(2);
    expect(screen.getByText("Invoice needed — Contractor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Upload invoice" }));
    expect(state.navigate).toHaveBeenCalledWith("/accounts?projectId=delville&vendorId=contractor&action=addInvoice");
  });

  it("removes a covered reminder without doubling the cost", () => {
    const view = openProject();
    state.accounting = {
      ...state.accounting,
      paymentsByCategory: state.accounting.paymentsByCategory.map((row: any) => ({ ...row, missingInvoiceVendors: [] })),
      invoicesByCategory: [{ categoryName: "Civil", totalInvoiced: 21800000, vendorNames: ["Contractor"] }],
    };
    view.rerender(<ProjectCostPage />);
    expect(screen.queryByText("Invoice needed — Contractor")).toBeNull();
    expect(screen.getAllByText("219.00 lacs").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("437.00 lacs")).toBeNull();
  });

  it.each([undefined, 1])("shows existing invoices as a review, not a request to upload again (count %s)", invoiceCount => {
    state.accounting.paymentsByCategory[0].missingInvoiceVendors[0] = {
      vendorId: "contractor", vendorName: "Contractor", paidAmount: 21800000,
      invoicedAmount: 18000000, uncoveredAmount: 3800000, invoiceCount,
    };
    openProject();
    expect(screen.queryByText("Invoice needed — Contractor")).toBeNull();
    expect(screen.getByText("Review invoice/payment difference — Contractor")).toBeTruthy();
    expect(screen.getByText(/Invoices are already recorded/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upload invoice" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View invoices" }));
    expect(state.navigate).toHaveBeenCalledWith("/accounts?projectId=delville&vendorId=contractor&action=viewAccounts");
  });

  it("recognises a recorded zero-value invoice and does not request a duplicate upload", () => {
    state.accounting.paymentsByCategory[0].missingInvoiceVendors[0].invoiceCount = 1;
    openProject();
    expect(screen.getByText("Review invoice/payment difference — Contractor")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upload invoice" })).toBeNull();
  });

  it("lets a project manager review existing invoices without starting an upload", () => {
    state.role = "project_manager";
    state.accounting.paymentsByCategory[0].missingInvoiceVendors[0].invoicedAmount = 18000000;
    openProject();
    fireEvent.click(screen.getByRole("button", { name: "View invoices" }));
    expect(state.navigate).toHaveBeenCalledWith("/accounts?projectId=delville&vendorId=contractor&action=viewAccounts");
  });

  it("offers a view-only action to a project manager", () => {
    state.role = "project_manager";
    openProject();
    expect(screen.queryByRole("button", { name: "Upload invoice" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View account" }));
    expect(state.navigate).toHaveBeenCalledWith("/accounts?projectId=delville&vendorId=contractor&action=viewAccounts");
  });

  it("reports accounting failures rather than displaying missing payments as zero", () => {
    state.error = true;
    openProject();
    expect(screen.queryByText("219.00 lacs")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(state.refetch).toHaveBeenCalled();
  });
});
