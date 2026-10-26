export const MAX_PROGRESS_REPORT_FILES = 10;
export const MAX_PROGRESS_REPORT_FILE_BYTES = 50 * 1024 * 1024;

export function validateProgressReportFiles(files: File[]): string | null {
  if (files.length > MAX_PROGRESS_REPORT_FILES) {
    return `Select no more than ${MAX_PROGRESS_REPORT_FILES} attachments.`;
  }
  const oversized = files.find(file => file.size > MAX_PROGRESS_REPORT_FILE_BYTES);
  if (oversized) {
    return `${oversized.name} is larger than the 50 MB attachment limit.`;
  }
  return null;
}

// File bytes go straight to storage, not through the application's request-size limit.
export async function saveProgressReport(
  fields: Record<string, string>, files: File[], reportId?: string,
) {
  const error = validateProgressReportFiles(files);
  if (error) throw new Error(error);
  let uploads: Array<{ id: string; uploadUrl: string }> = [];
  try {
    if (files.length) {
      const prepared = await fetch("/api/progress-reports/upload-urls", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: fields.projectId,
          files: files.map(file => ({ name: file.name, size: file.size, type: file.type })),
        }),
      });
      if (!prepared.ok) throw await progressReportSaveError(prepared);
      uploads = (await prepared.json()).uploads;
      for (let index = 0; index < files.length; index++) {
        const uploaded = await fetch(uploads[index].uploadUrl, {
          method: "PUT", credentials: "omit",
          headers: { "Content-Type": files[index].type },
          body: files[index],
        });
        if (!uploaded.ok) throw new Error(`Could not upload ${files[index].name} (HTTP ${uploaded.status}). Your report has not been saved; please retry.`);
      }
    }
    const response = await fetch(reportId ? `/api/progress-reports/${reportId}` : "/api/progress-reports", {
      method: reportId ? "PUT" : "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, uploadIds: uploads.map(upload => upload.id) }),
    });
    if (!response.ok) throw await progressReportSaveError(response);
    return await response.json();
  } finally {
    if (uploads.length) {
      // Best effort cleanup must not turn a successful save into a failure.
      await fetch("/api/progress-reports/uploads", {
        method: "DELETE", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadIds: uploads.map(upload => upload.id) }),
      }).catch(() => undefined);
    }
  }
}

export async function progressReportSaveError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null);
  if (body && typeof body.error === "string" && body.error.trim()) {
    return new Error(body.error);
  }
  if (response.status === 413) {
    return new Error("The upload is too large for the server (HTTP 413). Try smaller attachments.");
  }
  if (response.status === 401 || response.status === 403) {
    return new Error(`The upload was denied (HTTP ${response.status}). Check your sign-in and project access.`);
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return new Error(`The server was unavailable (HTTP ${response.status}). Please try again.`);
  }
  return new Error(`The report could not be saved (HTTP ${response.status}). Please try again or share this code with your administrator.`);
}