// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DrawingEmailForm } from "../client/src/components/DrawingEmailForm";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function compose() {
  render(<DrawingEmailForm endpoint="/drawing/revision/email" fileName="Project - Plan - Rev A.pdf" />);
  fireEvent.click(screen.getByRole("button", { name: "Send by email" }));
  fireEvent.change(screen.getByLabelText("Recipient email"), { target: { value: "recipient@example.com" } });
  fireEvent.change(screen.getByLabelText("Message (optional)"), { target: { value: "Please review." } });
  fireEvent.click(screen.getByRole("button", { name: "Send PDF" }));
}
describe("drawing email form", () => {
  it("sends recipient and message, without uploading the PDF again", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal("fetch", fetcher);
    compose();
    expect((await screen.findByRole("status")).textContent).toContain("recipient@example.com");
    expect(fetcher).toHaveBeenCalledWith("/drawing/revision/email", expect.objectContaining({
      method: "POST", credentials: "include",
      body: JSON.stringify({ to: "recipient@example.com", message: "Please review." }),
    }));
  });
  it("preserves entered details and shows server errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Email service unavailable" }) }));
    compose();
    expect((await screen.findByRole("alert")).textContent).toContain("Email service unavailable");
    expect((screen.getByLabelText("Recipient email") as HTMLInputElement).value).toBe("recipient@example.com");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
