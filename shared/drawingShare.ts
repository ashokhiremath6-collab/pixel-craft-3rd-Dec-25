/** A portable attachment name, without storage IDs or path/header characters. */
export function drawingPdfName(project: string, title: string, revision: string) {
  const clean = (text: string) => text.replace(/[\x00-\x1f/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  return `${clean(project).slice(0, 60)} - ${clean(title.replace(/\.pdf$/i, "")).slice(0, 90)} - Rev ${clean(revision).slice(0, 12)}.pdf`;
}
