import { RENDER_LIMITS } from "@shared/renderWorkspace";

export function googleDriveFileId(input: string): string {
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("Paste a Google Drive file link."); }
  if (url.protocol !== "https:" || url.hostname !== "drive.google.com" || url.port || url.username || url.password) {
    throw new Error("Only HTTPS Google Drive file links are supported.");
  }
  const id = /^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname)?.[1] ||
    (["/open", "/uc"].includes(url.pathname) ? url.searchParams.get("id") : null);
  if (!id || !/^[A-Za-z0-9_-]{10,200}$/.test(id)) throw new Error("Use a link to one Drive file, not a folder.");
  return id;
}
function trustedDownload(url: URL) {
  return url.protocol === "https:" && !url.port && !url.username && !url.password &&
    (["drive.google.com", "drive.usercontent.google.com"].includes(url.hostname) ||
      /^doc-[a-z0-9-]+-docs\.googleusercontent\.com$/.test(url.hostname));
}
export async function downloadGoogleDriveFile(input: string, fallbackName: string, fetcher: typeof fetch = fetch, maximum = RENDER_LIMITS.uploadBytes) {
  const id = googleDriveFileId(input);
  let url = new URL(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`);
  const signal = AbortSignal.timeout(30_000);
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!trustedDownload(url)) throw new Error("Drive redirected outside its trusted download hosts. Download the file and upload it directly.");
    const response = await fetcher(url, { redirect: "manual", signal, headers: { "Accept-Encoding": "identity" } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Drive returned an invalid redirect.");
      url = new URL(location, url); continue;
    }
    if (!response.ok || /text\/html/i.test(response.headers.get("content-type") || "")) {
      await response.body?.cancel();
      throw new Error("Drive did not provide a downloadable file. Use an accessible file link or download it and upload directly. Private Drive files require authorised access.");
    }
    if (Number(response.headers.get("content-length") || 0) > maximum) {
      await response.body?.cancel(); throw new Error(`Maximum Drive import size is ${maximum / 1024 / 1024} MB.`);
    }
    if (!response.body) throw new Error("Drive returned an empty file.");
    const chunks: Buffer[] = []; let bytes = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        bytes += part.value.length;
        if (bytes > maximum) { await reader.cancel(); throw new Error(`Maximum Drive import size is ${maximum / 1024 / 1024} MB.`); }
        chunks.push(Buffer.from(part.value));
      }
    } finally { reader.releaseLock(); }
    const disposition = response.headers.get("content-disposition") || "";
    let name = /filename="([^"]+)"/i.exec(disposition)?.[1] || /filename=([^;]+)/i.exec(disposition)?.[1] || fallbackName;
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
    if (encoded) { try { name = decodeURIComponent(encoded); } catch { /* Use the safe plain filename. */ } }
    name = name.replace(/\\/g, "/").split("/").pop()!.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 180);
    return { buffer: Buffer.concat(chunks), filename: name || fallbackName };
  }
  throw new Error("Drive returned too many redirects. Download and upload the file directly.");
}
