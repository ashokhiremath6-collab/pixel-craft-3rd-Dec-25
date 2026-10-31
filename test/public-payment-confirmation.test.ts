import { describe, expect, it, vi } from "vitest";
import { confirmPublicPayment } from "../server/lib/publicPaymentConfirmation";

function fixture(status = "pending", clientUtr: string | null = null) {
  let row = { id: "request", vendorId: "vendor", status, clientUtr, clientPaidAt: null as Date | null };
  const store = {
    find: vi.fn(async () => ({ ...row })),
    paymentMethod: vi.fn(async () => "bank_transfer"),
    record: vi.fn(async (_id: string, _token: string, reference: string) => {
      if (!["pending", "acknowledged"].includes(row.status)) return undefined;
      row = { ...row, status: "client_paid", clientUtr: reference, clientPaidAt: new Date() };
      return { ...row };
    }),
  };
  return { store, row: () => row };
}
describe("public payment reference submission", () => {
  it.each(["pending", "acknowledged"])("records a fresh %s request without verifying payment", async status => {
    const f = fixture(status);
    const result = await confirmPublicPayment("link", "  BANK123  ", f.store);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ status: "client_paid", clientUtr: "BANK123" });
    expect(f.store.record).toHaveBeenCalledTimes(1);
  });
  it("treats a repeat of the same reference as success without rewriting it", async () => {
    const f = fixture();
    const first = await confirmPublicPayment("link", "BANK123", f.store);
    const repeat = await confirmPublicPayment("link", "BANK123", f.store);
    expect(repeat).toEqual(first);
    expect(f.store.record).toHaveBeenCalledTimes(1);
  });
  it("handles simultaneous duplicate submissions with a single write", async () => {
    const f = fixture();
    const results = await Promise.all([
      confirmPublicPayment("link", "BANK123", f.store),
      confirmPublicPayment("link", "BANK123", f.store),
    ]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect(results[0].body).toEqual(results[1].body);
  });
  it("does not call a client-submitted reference designer-confirmed", async () => {
    const f = fixture("client_paid", "EXISTING");
    const result = await confirmPublicPayment("link", "DIFFERENT", f.store);
    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({ code: "REFERENCE_RECORDED" });
    expect(result.body).not.toEqual({ error: "Already confirmed" });
    expect(f.store.record).not.toHaveBeenCalled();
    expect(f.row().clientUtr).toBe("EXISTING");
  });
  it("never overwrites designer verification", async () => {
    const f = fixture("confirmed", "EXISTING");
    expect((await confirmPublicPayment("link", "EXISTING", f.store)).status).toBe(200);
    expect((await confirmPublicPayment("link", "DIFFERENT", f.store)).body).toMatchObject({ code: "PAYMENT_VERIFIED" });
    expect(f.store.record).not.toHaveBeenCalled();
    expect(f.row().status).toBe("confirmed");
  });
  it("requires a reference for a fresh request", async () => {
    const f = fixture();
    expect((await confirmPublicPayment("link", "", f.store)).status).toBe(400);
    expect(f.store.record).not.toHaveBeenCalled();
  });
  it("preserves GPay transaction ID validation", async () => {
    const f = fixture();
    f.store.paymentMethod.mockResolvedValue("gpay");
    expect((await confirmPublicPayment("link", "", f.store)).body).toEqual({ error: "GPay transaction ID is required" });
  });
  it("rejects inactive requests without a write", async () => {
    const f = fixture("cancelled");
    expect((await confirmPublicPayment("link", "BANK123", f.store)).status).toBe(409);
    expect(f.store.record).not.toHaveBeenCalled();
  });
  it("handles missing tokens without a write", async () => {
    const f = fixture();
    f.store.find.mockResolvedValue(undefined as any);
    expect((await confirmPublicPayment("missing", "BANK123", f.store)).status).toBe(404);
    expect(f.store.record).not.toHaveBeenCalled();
  });
});
