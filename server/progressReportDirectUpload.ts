import { randomUUID } from "crypto";
import { z } from "zod";
import { ObjectStorageService } from "./objectStorage";

const MAX_BYTES = 50 * 1024 * 1024;
const types = [
  "application/pdf", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/jpeg", "image/png", "image/webp",
] as const;
const uploadSchema = z.object({
  projectId: z.string().min(1),
  files: z.array(z.object({
    name: z.string().min(1).max(255),
    size: z.number().int().positive().max(MAX_BYTES),
    type: z.enum(types),
  })).min(1).max(10),
});
type Ticket = {
  path: string; name: string; size: number; type: string;
  orgId: string; projectId: string; expires: number;
};
const saveSession = (req: any) => new Promise<void>((resolve, reject) =>
  req.session.save((error: any) => error ? reject(error) : resolve()));
const invalid = (message: string) => Object.assign(new Error(message), { status: 400 });

// Only server-issued, session-bound IDs are accepted. Never accept client object paths.
export async function prepareProgressReportUploads(req: any, orgId: string) {
  const body = uploadSchema.parse(req.body);
  const service = new ObjectStorageService();
  const tickets: Record<string, Ticket> = req.session.progressReportUploads || {};
  for (const [id, ticket] of Object.entries(tickets)) {
    if (ticket.expires < Date.now()) {
      try { await (await service.getObjectEntityFile(ticket.path)).delete(); } catch { /* Already absent. */ }
      delete tickets[id];
    }
  }
  if (Object.keys(tickets).length + body.files.length > 20) {
    throw invalid("Too many unfinished uploads. Please finish or retry your previous report.");
  }
  const uploads = [];
  for (const file of body.files) {
    const uploadUrl = await service.getObjectEntityUploadURL();
    const id = randomUUID();
    tickets[id] = {
      ...file, path: service.normalizeObjectEntityPath(uploadUrl),
      orgId, projectId: body.projectId, expires: Date.now() + 15 * 60 * 1000,
    };
    uploads.push({ id, uploadUrl });
  }
  req.session.progressReportUploads = tickets;
  await saveSession(req);
  return uploads;
}

export async function readProgressReportUploads(
  req: any, orgId: string, projectId: string,
  validate: (file: Express.Multer.File) => boolean,
): Promise<Express.Multer.File[]> {
  if (req.body.uploadIds === undefined) return [];
  const ids = z.array(z.string().uuid()).max(10).parse(req.body.uploadIds);
  if (new Set(ids).size !== ids.length) throw invalid("Duplicate report attachment.");
  const tickets: Record<string, Ticket> = req.session.progressReportUploads || {};
  const service = new ObjectStorageService();
  const files: Express.Multer.File[] = [];
  for (const id of ids) {
    const ticket = tickets[id];
    if (!ticket || ticket.orgId !== orgId || ticket.projectId !== projectId || ticket.expires < Date.now()) {
      throw invalid("Attachment upload expired or belongs to another project. Please select the file again.");
    }
    const object = await service.getObjectEntityFile(ticket.path);
    const [metadata] = await object.getMetadata();
    if (Number(metadata.size) !== ticket.size || Number(metadata.size) > MAX_BYTES) {
      throw invalid(`${ticket.name} does not match its declared size or exceeds the 50 MB limit.`);
    }
    const [buffer] = await object.download({ validation: "crc32c" });
    const file = {
      originalname: ticket.name, size: buffer.length, mimetype: ticket.type, buffer,
    } as Express.Multer.File;
    if (buffer.length !== ticket.size || !validate(file)) {
      throw invalid(`${ticket.name} does not match an allowed report file type or size.`);
    }
    files.push(file);
  }
  // The existing save path copies verified bytes to a new private object before committing.
  // This prevents an outstanding signed PUT URL from modifying a saved attachment.
  return files;
}

export async function discardProgressReportUploads(req: any) {
  const ids = z.array(z.string().uuid()).max(10).parse(req.body.uploadIds);
  const tickets: Record<string, Ticket> = req.session.progressReportUploads || {};
  const service = new ObjectStorageService();
  for (const id of ids) {
    const ticket = tickets[id];
    if (!ticket) continue;
    try { await (await service.getObjectEntityFile(ticket.path)).delete(); } catch { /* Absent or retried later. */ }
    delete tickets[id];
  }
  req.session.progressReportUploads = tickets;
  await saveSession(req);
}
