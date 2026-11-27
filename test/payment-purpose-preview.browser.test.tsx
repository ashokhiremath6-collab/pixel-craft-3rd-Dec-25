// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { PaymentPurposePreview } from "../client/src/components/PaymentPurposePreview";

afterEach(cleanup);
describe("client-facing payment purpose preview", () => {
  it("keeps the purpose separate from the advance terms and updates to match edits", () => {
    const { rerender } = render(<PaymentPurposePreview description="Wardrobe wallpaper" remarks="60% Advance" />);
    const preview = within(screen.getByRole("region", { name: "Client email preview" }));
    expect(preview.getByText("Purpose of payment")).toBeTruthy();
    expect(preview.getByText("Wardrobe wallpaper")).toBeTruthy();
    expect(preview.getByText("Payment terms / remarks")).toBeTruthy();
    expect(preview.getByText("60% Advance")).toBeTruthy();
    rerender(<PaymentPurposePreview description="Wallpaper supply and installation" remarks="Balance on completion" />);
    expect(preview.queryByText("Wardrobe wallpaper")).toBeNull();
    expect(preview.getByText("Wallpaper supply and installation")).toBeTruthy();
    expect(preview.getByText("Balance on completion")).toBeTruthy();
  });
  it("prompts for an empty purpose and omits empty remarks", () => {
    render(<PaymentPurposePreview description="" remarks=" " />);
    expect(screen.getByText("Enter what this payment is for above.")).toBeTruthy();
    expect(screen.queryByText("Payment terms / remarks")).toBeNull();
  });
});
