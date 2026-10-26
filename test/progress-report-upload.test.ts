import { afterEach, describe, expect, it, vi } from "vitest";
import { progressReportSaveError, saveProgressReport, validateProgressReportFiles } from "../client/src/lib/progressReportUpload";

afterEach(() => vi.restoreAllMocks());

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

  it.each([undefined, "existing-report"])("uploads bytes outside the app and saves a small report request (%s)", async (reportId) => {
    const file = { name: "report.pdf", size: 50 * 1024 * 1024, type: "application/pdf" } as File;
    const fetcher = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ uploads: [{ id: "ticket", uploadUrl: "https://storage.example/upload" }] }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ id: "saved" }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    expect(await saveProgressReport({ projectId: "project", summary: "Update" }, [file], reportId)).toEqual({ id: "saved" });
    expect(fetcher.mock.calls[1]).toEqual(["https://storage.example/upload", expect.objectContaining({
      method: "PUT", credentials: "omit", body: file,
    })]);
    expect(fetcher.mock.calls[2][0]).toBe(reportId ? `/api/progress-reports/${reportId}` : "/api/progress-reports");
    const savedBody = JSON.parse(fetcher.mock.calls[2][1]!.body as string);
    expect(savedBody).toEqual({ projectId: "project", summary: "Update", uploadIds: ["ticket"] });
    expect(fetcher.mock.calls[2][1]!.method).toBe(reportId ? "PUT" : "POST");
    expect(fetcher.mock.calls[3][1]!.method).toBe("DELETE");
  });

  it("does not save a partial report when storage rejects a file and clears staging", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ uploads: [{ id: "ticket", uploadUrl: "https://storage.example/upload" }] }))
      .mockResolvedValueOnce(new Response(null, { status: 413 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(saveProgressReport({ projectId: "project" }, [
      { name: "report.pdf", type: "application/pdf", size: 100 } as File,
    ])).rejects.toThrow("Your report has not been saved");
    expect(fetcher.mock.calls.map(call => call[1]!.method)).toEqual(["POST", "PUT", "DELETE"]);
  });

  it("saves text-only edits without requesting an upload URL", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ id: "saved" }));
    await saveProgressReport({ projectId: "project", summary: "Text only" }, [], "existing");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("/api/progress-reports/existing");
  });
});