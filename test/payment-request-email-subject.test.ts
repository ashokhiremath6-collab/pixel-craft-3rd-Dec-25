import { describe, expect, it } from "vitest";
import { paymentRequestEmailSubject } from "../server/email";

describe("payment request email subject", () => {
  it("puts the vendor first so it is visible in mobile inbox previews", () => {
    expect(paymentRequestEmailSubject({
      vendorName: "Aarav Electricals",
      amount: 12500,
      projectName: "Shamrock",
      requestId: "927647e6-7bd2-4622-9f94-7690b5fff830",
    })).toBe("Pay Aarav Electricals · ₹12,500.00 · Shamrock · #927647e6 · Pixelcraft Designs");
  });

  it("handles requests without a project or reference", () => {
    expect(paymentRequestEmailSubject({ vendorName: "Vendor B", amount: 500 }))
      .toBe("Pay Vendor B · ₹500.00 · Pixelcraft Designs");
  });
});