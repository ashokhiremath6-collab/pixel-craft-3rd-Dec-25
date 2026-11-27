// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PaymentRequestPublicPage from "../client/src/pages/PaymentRequestPublicPage";

vi.mock("wouter", () => ({ useRoute: () => [true, { token: "test-link" }] }));
let client: QueryClient;
let row: any;
let post: any;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  row = { id: "request", status: "pending", amount: "243864", vendorName: "Test Lighting",
    projectName: "Test Project", description: "Lights", orgName: "Test Studio",
    paymentMethod: "bank_transfer", clientUtr: null };
  post = null;
  fetchMock = vi.fn(async (_url, opts) => {
    if (opts?.method === "POST") {
      if (post) {
        row = { ...row, ...post.row };
        return new Response(JSON.stringify(post.body), { status: post.status });
      }
      row = { ...row, status: "client_paid", clientUtr: JSON.parse(opts.body).clientUtr.trim() };
    }
    return new Response(JSON.stringify(row));
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); });
const mount = () => render(<QueryClientProvider client={client}><PaymentRequestPublicPage /></QueryClientProvider>);
describe("public payment request status", () => {
  it("shows the purpose and payment terms separately on the client's confirmation link", async () => {
    row.description = "WALK-IN WARDROBE WALLPAPER";
    row.remarks = "60% Advance";
    mount();
    expect(await screen.findByText("Purpose of payment")).toBeTruthy();
    expect(screen.getByText("WALK-IN WARDROBE WALLPAPER")).toBeTruthy();
    expect(screen.getByText("Payment terms / remarks")).toBeTruthy();
    expect(screen.getByText("60% Advance")).toBeTruthy();
  });
  it("records a fresh reference and displays awaiting verification rather than payment confirmed", async () => {
    mount();
    fireEvent.change(await screen.findByLabelText("UTR / Transaction Reference"), { target: { value: "BANK123" } });
    fireEvent.click(screen.getByRole("button", { name: "I've Made the Payment" }));
    expect(await screen.findByText("Payment reference recorded")).toBeTruthy();
    expect(screen.getByText(/Awaiting your designer's verification/)).toBeTruthy();
    expect(screen.queryByText("Payment confirmed!")).toBeNull();
    expect(screen.queryByRole("button", { name: "I've Made the Payment" })).toBeNull();
  });
  it.each(["client_paid", "confirmed"])("shows the correct existing %s state without a submission form", async status => {
    row.status = status;
    row.clientUtr = "EXISTING";
    mount();
    expect(await screen.findByText(status === "confirmed" ? "Payment verified by your designer" : "Payment reference recorded")).toBeTruthy();
    expect(screen.queryByLabelText("UTR / Transaction Reference")).toBeNull();
    expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(0);
  });
  it("refreshes stale status after a competing submission rather than leaving the form stuck", async () => {
    post = { status: 409, body: { error: "Reference already recorded" }, row: { status: "client_paid", clientUtr: "OTHER" } };
    mount();
    fireEvent.change(await screen.findByLabelText("UTR / Transaction Reference"), { target: { value: "BANK123" } });
    fireEvent.click(screen.getByRole("button", { name: "I've Made the Payment" }));
    expect(await screen.findByText("Payment reference recorded")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I've Made the Payment" })).toBeNull();
  });
  it("shows readable validation errors without JSON or Error prefixes", async () => {
    post = { status: 400, body: { error: "Reference could not be recorded" }, row: {} };
    mount();
    fireEvent.change(await screen.findByLabelText("UTR / Transaction Reference"), { target: { value: "BANK123" } });
    fireEvent.click(screen.getByRole("button", { name: "I've Made the Payment" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Reference could not be recorded"));
  });
});
