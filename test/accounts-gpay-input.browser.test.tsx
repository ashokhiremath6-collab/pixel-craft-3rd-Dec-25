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
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock("wouter", () => ({ useSearch: () => "?vendorId=vendor" }));
vi.mock("@/components/FileViewerModal", () => ({ FileViewerModal: () => null }));
vi.mock("@/components/VendorGpayQrUpload", () => ({ VendorGpayQrUpload: () => null }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: (...args: any[]) => fixture.save(...args) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }: any) => ({
    data: queryKey.length === 1 && queryKey[0] === "/api/vendors" ? fixture.vendors
      : queryKey[0] === "/api/projects" ? fixture.projects : fixture.empty,
    isLoading: false,
  }),
  useMutation: (options: any) => ({
    mutate: (data: any) => options.mutationFn(data),
    isPending: false,
  }),
}));
import AccountsPage from "../client/src/pages/AccountsPage";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each(["bank_transfer", "gpay"])("lets staff type and save a GPay number starting with %s", async (paymentMethod) => {
  fixture.vendors[0].paymentMethod = paymentMethod;
  render(<AccountsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Payment Details" }));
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
