// @vitest-environment jsdom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { getPage } = vi.hoisted(() => ({ getPage: vi.fn() }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 5, getPage }),
    destroy: vi.fn(),
  }),
}));

import { MobilePdfViewer } from "../client/src/components/MobilePdfViewer";

describe("mobile PDF page navigation", () => {
  beforeEach(() => {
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
  });

  it("can reach pages beyond page two on a narrow screen", async () => {
    render(<MobilePdfViewer fileUrl="/api/progress-reports/attachments/1/download"
      zoom={100} fitWidth onDownload={vi.fn()} />);

    expect(await screen.findByText("Page 1 of 5")).toBeTruthy();
    const next = screen.getByRole("button", { name: "Next PDF page" });
    fireEvent.click(next);
    fireEvent.click(next);
    await waitFor(() => expect(screen.getByText("Page 3 of 5")).toBeTruthy());
    await waitFor(() => expect(getPage).toHaveBeenCalledWith(3));
  });
});