// @vitest-environment jsdom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { getPage, getDocument } = vi.hoisted(() => ({ getPage: vi.fn(), getDocument: vi.fn() }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument,
}));

import { MobilePdfViewer } from "../client/src/components/MobilePdfViewer";

describe("mobile PDF page navigation", () => {
  beforeEach(() => {
    getDocument.mockImplementation(() => ({
      promise: Promise.resolve({ numPages: 5, getPage }),
      destroy: vi.fn(),
    }));
    vi.stubGlobal("ResizeObserver", class {
      constructor(private callback: ResizeObserverCallback) {}
      observe() {
        this.callback([{ contentRect: { width: 375 } } as ResizeObserverEntry], this as any);
      }
      disconnect() {}
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
    getPage.mockImplementation(async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    }));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    getPage.mockReset();
    getDocument.mockReset();
  });

  it("can reach pages beyond page two on a narrow screen", async () => {
    render(<MobilePdfViewer fileUrl="/api/progress-reports/attachments/1/download"
      zoom={100} fitWidth onDownload={vi.fn()} />);

    expect(await screen.findByText("Page 1 of 5")).toBeTruthy();
    expect(getDocument).toHaveBeenCalledWith({
      url: "/api/progress-reports/attachments/1/download", withCredentials: true,
    });
    const next = screen.getByRole("button", { name: "Next PDF page" });
    fireEvent.click(next);
    fireEvent.click(next);
    await waitFor(() => expect(screen.getByText("Page 3 of 5")).toBeTruthy());
    await waitFor(() => expect(getPage).toHaveBeenCalledWith(3));
  });

  it("previews a signed storage PDF without cookies and retains page navigation", async () => {
    const url = "https://storage.googleapis.com/drawing-fixture/plan.pdf?signature=fixture";
    render(<MobilePdfViewer fileUrl={url} zoom={100} fitWidth onDownload={vi.fn()} />);
    expect(await screen.findByText("Page 1 of 5")).toBeTruthy();
    expect(getDocument).toHaveBeenCalledWith({ url, withCredentials: false });
    fireEvent.click(screen.getByRole("button", { name: "Next PDF page" }));
    await waitFor(() => expect(getPage).toHaveBeenCalledWith(2));
    expect(screen.queryByRole("button", { name: "Download PDF" })).toBeNull();
  });

  it("keeps the download option when a PDF genuinely fails to load", async () => {
    getDocument.mockImplementation(() => ({
      promise: Promise.reject(new Error("Invalid PDF")),
      destroy: vi.fn(),
    }));
    const onDownload = vi.fn();
    render(<MobilePdfViewer fileUrl="/api/fixture.pdf" zoom={100} fitWidth onDownload={onDownload} />);
    fireEvent.click(await screen.findByRole("button", { name: "Download PDF" }));
    expect(onDownload).toHaveBeenCalledOnce();
  });
});