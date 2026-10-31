import { describe, expect, it } from "vitest";
import { paymentRequestEmailSubject } from "../server/email";
import { paymentEmailSearch, paymentEmailGmailUrl } from "../shared/paymentEmailSearch";

describe("payment request email subject", () => {
  it("puts the vendor first so it is visible in mobile inbox previews", () => {
    expect(paymentRequestEmailSubject({
      vendorName: "Aarav Electricals",
      amount: 12500,
      projectName: "Shamrock",
      requestId: "927647e6-7bd2-4622-9f94-7690b5fff830",
    })).toBe("Pay Aarav Electricals · [Pixelcraft Payment] · ₹12,500.00 · Shamrock · #927647e6 · Pixelcraft Designs");
  });

  it("handles requests without a project or reference", () => {
    expect(paymentRequestEmailSubject({ vendorName: "Vendor B", amount: 500 }))
      .toBe("Pay Vendor B · [Pixelcraft Payment] · ₹500.00 · Pixelcraft Designs");
  });
  it("searches all mail by the existing short subject reference, including older messages", () => {
    expect(paymentEmailSearch("927647e6-7bd2-4622-9f94-7690b5fff830"))
      .toBe("in:anywhere subject:927647e6");
  });
  it("encodes the Gmail search and never includes a payment confirmation link", () => {
    const url = paymentEmailGmailUrl("927647e6-7bd2-4622-9f94-7690b5fff830");
    expect(url).toBe("https://mail.google.com/mail/#search/in%3Aanywhere%20subject%3A927647e6");
    expect(url).not.toContain("/pay/");
  });
});