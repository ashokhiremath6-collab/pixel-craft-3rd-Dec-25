import { describe, expect, it } from "vitest";
import { validatePaymentConfirmationReference } from "../server/lib/paymentConfirmationReference";

describe("payment confirmation reference", () => {
  it("requires the Google Pay transaction ID instead of allowing blank confirmations", () => {
    expect(validatePaymentConfirmationReference("", "gpay")).toEqual({ error: "GPay transaction ID is required" });
    expect(validatePaymentConfirmationReference("   ", "upi")).toEqual({ error: "GPay transaction ID is required" });
    expect(validatePaymentConfirmationReference(undefined, "gpay")).toEqual({ error: "GPay transaction ID is required" });
  });

  it("stores the supplied Google Pay ID without demanding a bank UTR", () => {
    expect(validatePaymentConfirmationReference("  432109876543  ", "gpay")).toEqual({ value: "432109876543" });
    expect(validatePaymentConfirmationReference(" CICAgID1234 ", "gpay")).toEqual({ value: "CICAgID1234" });
  });

  it("still requires a bank transfer UTR and limits length", () => {
    expect(validatePaymentConfirmationReference("", "bank_transfer")).toEqual({ error: "UTR / transaction reference is required" });
    expect(validatePaymentConfirmationReference(" HDFC012345 ", "bank_transfer")).toEqual({ value: "HDFC012345" });
    expect(validatePaymentConfirmationReference("x".repeat(121), "gpay")).toEqual({
      error: "GPay transaction ID must be 120 characters or fewer",
    });
  });
});