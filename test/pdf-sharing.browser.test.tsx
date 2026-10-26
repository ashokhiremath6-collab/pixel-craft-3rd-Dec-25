// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PdfShareButton } from "../client/src/components/PdfShareButton";

function setup(content = "%PDF-1.7\nexample") {
  const blob = new Blob([content], { type: "application/pdf" });
  // jsdom's Blob lacks text(); retain real bytes for the forwarded File.
  Object.defineProperty(blob, "slice", { value: () => ({ text: async () => content.slice(0, 5) }) });
  const fetcher = vi.fn().mockResolvedValue({ ok: true, blob: async () => blob });
  vi.stubGlobal("fetch", fetcher);
  const share = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(navigator, "share", "get").mockReturnValue(share);
  vi.spyOn(navigator, "canShare", "get").mockReturnValue(() => true);
  return { share, fetcher };
}

// jsdom does not provide Web Share; expose configurable getters for each test.
Object.defineProperty(navigator, "share", { configurable: true, get: () => undefined });
Object.defineProperty(navigator, "canShare", { configurable: true, get: () => undefined });

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("drawing PDF forwarding", () => {
  it("prepares the file before a click and shares a PDF attachment, not an app link", async () => {
    const { share, fetcher } = setup();
    render(<PdfShareButton fileUrl="/private-drawing" fileName="Bath R2.pdf" />);
    const button = await screen.findByRole("button", { name: "Share PDF" });
    expect(share).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(share).toHaveBeenCalledTimes(1);
    const data = share.mock.calls[0][0];
    expect(data.files[0].name).toBe("Bath R2.pdf");
    expect(data.files[0].type).toBe("application/pdf");
    const reader = new FileReader();
    const contents = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
    reader.readAsText(data.files[0]);
    expect(await contents).toBe("%PDF-1.7\nexample");
    expect(data.url).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("treats dismissing the phone share sheet as cancellation, not failure", async () => {
    const { share } = setup();
    share.mockRejectedValue(new DOMException("Cancelled", "AbortError"));
    render(<PdfShareButton fileUrl="/drawing" />);
    fireEvent.click(await screen.findByRole("button", { name: "Share PDF" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Share PDF" })).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers a real file download when native file sharing is unsupported", async () => {
    setup();
    vi.spyOn(navigator, "canShare", "get").mockReturnValue(() => false);
    const create = vi.fn().mockReturnValue("blob:pdf");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: create });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<PdfShareButton fileUrl="/drawing" fileName="Lobby.pdf" />);
    fireEvent.click(await screen.findByRole("button", { name: "Save PDF to forward" }));
    expect(create.mock.calls[0][0].name).toBe("Lobby.pdf");
    expect(click).toHaveBeenCalledOnce();
  });

  it("rejects an error/login page instead of forwarding it as a PDF", async () => {
    const { share } = setup("<html>Sign in</html>");
    render(<PdfShareButton fileUrl="/drawing" />);
    expect((await screen.findByRole("alert")).textContent).toContain("not a PDF");
    expect(share).not.toHaveBeenCalled();
  });

  it("shows preparation failures and allows retry", async () => {
    const { fetcher } = setup();
    fetcher.mockResolvedValueOnce({ ok: false, status: 403 });
    render(<PdfShareButton fileUrl="/drawing" />);
    expect((await screen.findByRole("alert")).textContent).toContain("403");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Share PDF" })).toBeTruthy();
  });
});
