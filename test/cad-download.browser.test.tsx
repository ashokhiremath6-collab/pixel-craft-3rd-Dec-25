// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/MobilePdfViewer", () => ({ MobilePdfViewer: () => null }));
import { FileViewerModal } from "../client/src/components/FileViewerModal";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CAD drawing download", () => {
  it("uses the authenticated attachment URL for both DWG download controls", () => {
    const downloaded: { href: string | null; filename: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloaded.push({ href: this.getAttribute("href"), filename: this.download });
    });
    const downloadUrl = "/api/working-drawings/drawing/view-url/revision?download=1";
    const fileName = "ATTADI CONTOUR FILE.dwg";
    render(<FileViewerModal isOpen onClose={() => {}} fileUrl="https://example.com/storage-id"
      downloadUrl={downloadUrl} fileName={fileName} />);
    expect(screen.queryByTestId("button-open-external")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Download original DWG" }));
    fireEvent.click(screen.getByTestId("button-download-file"));
    expect(downloaded).toEqual([
      { href: downloadUrl, filename: fileName },
      { href: downloadUrl, filename: fileName },
    ]);
  });
});
