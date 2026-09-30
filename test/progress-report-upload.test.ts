import { describe, expect, it } from "vitest";
import { progressReportSaveError, validateProgressReportFiles } from "../client/src/lib/progressReportUpload";

describe("progress report upload errors", () => {
  it("preserves readable errors from the app", async () => {
    const response = new Response(JSON.stringify({ error: "Access denied to this project" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
    expect((await progressReportSaveError(response)).message).toBe("Access denied to this project");
  });

  it("reports proxy failures without displaying HTML", async () => {
    const response = new Response("<html>Request too large</html>", { status: 413 });
    expect((await progressReportSaveError(response)).message).toContain("HTTP 413");
  });

  it("identifies an unavailable server even if it returns no JSON", async () => {
    const response = new Response("", { status: 503 });
    expect((await progressReportSaveError(response)).message).toContain("HTTP 503");
  });

  it("accepts attachments up to 50 MB and rejects larger ones", () => {
    expect(validateProgressReportFiles([{ name: "allowed.pdf", size: 50 * 1024 * 1024 } as File]))
      .toBeNull();
    expect(validateProgressReportFiles([{ name: "large.pdf", size: 50 * 1024 * 1024 + 1 } as File]))
      .toContain("50 MB attachment limit");
  });

  it("rejects more than ten attachments", () => {
    expect(validateProgressReportFiles(Array.from({ length: 11 }, (_, i) => ({ name: `${i}.pdf`, size: 1 } as File))))
      .toContain("10 attachments");
  });
});