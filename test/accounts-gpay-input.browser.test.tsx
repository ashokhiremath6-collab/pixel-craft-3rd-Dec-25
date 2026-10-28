// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const fixture = vi.hoisted(() => ({
  vendors: [{ id: "vendor", name: "Test vendor", paymentMethod: "bank_transfer" }],
  projects: [{ id: "project", projectName: "Shamrock" }],
  empty: [],
  user: { id: "staff", role: "designer" },
  save: vi.fn(),
  invalidate: vi.fn(),
  mutations: [] as any[],
  queries: [] as any[],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock("wouter", () => ({ useSearch: () => "?vendorId=vendor" }));
vi.mock("@/components/FileViewerModal", () => ({ FileViewerModal: () => null }));
vi.mock("@/components/VendorGpayQrUpload", () => ({ VendorGpayQrUpload: () => null }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: (...args: any[]) => fixture.save(...args) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: fixture.invalidate }),
  useQuery: (options: any) => {
    fixture.queries.push(options);
    const { queryKey } = options;
    return ({
    data: queryKey.length === 1 && queryKey[0] === "/api/vendors" ? fixture.vendors
      : queryKey[0] === "/api/projects" ? fixture.projects : fixture.empty,
    isLoading: false,
    });
  },
  useMutation: (options: any) => {
    fixture.mutations.push(options);
    return ({
    mutate: (data: any) => options.mutationFn(data),
    isPending: false,
    });
  },
}));
import AccountsPage from "../client/src/pages/AccountsPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  fixture.mutations.length = 0;
  fixture.queries.length = 0;
});

it.each(["bank_transfer", "gpay"])("lets staff type and save a GPay number starting with %s", async (paymentMethod) => {
  fixture.vendors[0].paymentMethod = paymentMethod;
  render(<AccountsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Payment Details" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog.className).toContain("max-h-[90dvh]");
  expect(dialog.className).toContain("overflow-y-auto");
  expect(dialog.className).toContain("overscroll-contain");
  fireEvent.click(screen.getByRole("button", { name: "GPay / UPI" }));
  const phone = screen.getByLabelText("GPay / UPI Phone Number") as HTMLInputElement;
  phone.focus();
  fireEvent.change(phone, { target: { value: "9876543210" } });
  expect(phone.value).toBe("9876543210");
  expect(phone.type).toBe("tel");
  fireEvent.click(screen.getByRole("button", { name: "RTGS / NEFT" }));
  const holder = screen.getByLabelText("Account Holder Name") as HTMLInputElement;
  fireEvent.change(holder, { target: { value: "Test account holder" } });
  expect(holder.value).toBe("Test account holder");
  fireEvent.click(screen.getByRole("button", { name: "GPay / UPI" }));
  expect((screen.getByLabelText("GPay / UPI Phone Number") as HTMLInputElement).value).toBe("9876543210");
  fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
  await waitFor(() => expect(fixture.save).toHaveBeenCalledWith(
    "PATCH", "/api/vendors/vendor/payment-details",
    expect.objectContaining({ paymentMethod: "gpay", gpayNumber: "9876543210" }),
  ));
});

it.each([
  ["Save to Accounts", "/confirm", { pr: { id: "request", vendorId: "vendor" }, date: "2026-10-23", notes: "" }],
  ["Add to Ledger", "paymentRequestId", { pr: { id: "request", vendorId: "vendor", amount: "39000" }, date: "2026-10-23", notes: "" }],
  ["Direct confirm", "/direct-confirm", { pr: { id: "request", vendorId: "vendor" }, date: "2026-10-23", utr: "REF", notes: "" }],
])("%s refreshes the entire payment statement after a successful save", async (_label, marker, variables) => {
  fixture.save.mockResolvedValue({ ok: true });
  render(<AccountsPage />);
  const mutation = fixture.mutations.find(options => options.mutationFn.toString().includes(marker as string));
  expect(mutation).toBeDefined();
  await mutation.mutationFn(variables);
  mutation.onSuccess(undefined, variables);
  // Prefix invalidation refreshes every cached project, including the all-projects statement.
  expect(fixture.invalidate).toHaveBeenCalledWith({ queryKey: ["/api/payments/all"] });
  expect(fixture.invalidate).toHaveBeenCalledWith({ queryKey: ["/api/project-cost"] });
  expect(fixture.save).toHaveBeenCalledTimes(1);
});

it("reloads saved statement data on return instead of retaining an indefinitely fresh snapshot", () => {
  render(<AccountsPage />);
  const summary = fixture.queries.find(options => options.queryKey[0] === "/api/payments/all");
  expect(summary).toMatchObject({
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
});

it("keeps the GPay payment request scrollable with its send button inside the dialog", async () => {
  fixture.vendors[0].paymentMethod = "gpay";
  render(<AccountsPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Request Payment/ }));
  const dialog = screen.getByRole("dialog");
  expect(dialog.className).toContain("max-h-[90dvh]");
  expect(dialog.className).toContain("overflow-y-auto");
  expect(dialog.className).toContain("overscroll-contain");
  expect(dialog.contains(screen.getByRole("button", { name: "Send Request" }))).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
