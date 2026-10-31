// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PaymentEmailSearch } from "../client/src/components/PaymentEmailSearch";

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.restoreAllMocks();
});
describe("payment email search actions", () => {
  it("shows the reference and opens the matching Gmail subject search", () => {
    render(<PaymentEmailSearch requestId="927647e6-7bd2-4622-9f94-7690b5fff830" />);
    expect(screen.getByText("#927647e6")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Find email in Gmail" });
    expect(link.getAttribute("href")).toContain("subject%3A927647e6");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
  it("copies the exact search without copying the confirmation token", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<PaymentEmailSearch requestId="927647e6-7bd2" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy email search" }));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("in:anywhere subject:927647e6");
  });
  it("shows a usable plain reference when clipboard access is denied", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("Permission denied")) },
    });
    render(<PaymentEmailSearch requestId="927647e6-7bd2" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy email search" }));
    expect((await screen.findByRole("status")).textContent).toBe("Search your inbox for: 927647e6");
  });
});
