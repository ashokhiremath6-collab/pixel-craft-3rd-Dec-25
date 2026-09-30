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