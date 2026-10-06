import type { RenderDocumentDetail } from "@shared/renderWorkspace";
import { renderWorkspaceApi } from "./renderWorkspaceApi";

export function acceptedConceptFile(detail: RenderDocumentDetail, expectedRevisionId: string, projectId: string): string {
  const revision = detail.revisions.find(item => item.id === detail.headId);
  if (detail.mode !== "concept" || detail.projectId !== projectId || detail.headId !== expectedRevisionId ||
      !revision || revision.status !== "accepted" || revision.manifest.mode !== "concept") {
    throw new Error("Accept the candidate before publishing. Reopen the current accepted version if another tab changed it.");
  }
  const imageFileId = revision.manifest.imageFileId;
  const file = detail.files.find(file => file.id === imageFileId);
  if (!file || file.format !== "image") throw new Error("The accepted concept image is missing.");
  return file.id;
}
export async function publishAcceptedConcept(input: {
  documentId: string; revisionId: string; projectId: string; customName?: string; roomType?: string;
}) {
  const detail = await renderWorkspaceApi.detail(input.documentId);
  const fileId = acceptedConceptFile(detail, input.revisionId, input.projectId);
  return renderWorkspaceApi.export(input.documentId, input.revisionId, fileId, {
    customName: input.customName, roomType: input.roomType,
  });
}
