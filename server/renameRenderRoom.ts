import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { moodboards, projects } from "@shared/schema";
import { db } from "./db";

export const renameRenderRoomSchema = z.object({
  projectId: z.string().min(1),
  assetType: z.literal("render"),
  ids: z.array(z.string().min(1)).min(1).max(5000)
    .transform(ids => [...new Set(ids)]),
  name: z.string().trim().min(1).max(100),
});

export class RenderRoomNotFound extends Error {}

// A room is the shared roomType on its renders, not their individual titles.
// Validate every requested row before changing any; mixed scopes fail closed.
export async function renameRenderRoom(
  orgId: string,
  input: z.infer<typeof renameRenderRoomSchema>,
) {
  return db.transaction(async tx => {
    const [project] = await tx.select({ id: projects.id }).from(projects)
      .where(and(eq(projects.id, input.projectId), eq(projects.orgId, orgId)));
    if (!project) throw new RenderRoomNotFound();
    const scope = and(
      eq(moodboards.orgId, orgId),
      eq(moodboards.projectId, input.projectId),
      eq(moodboards.assetType, "render"),
      inArray(moodboards.id, input.ids),
    );
    const rows = await tx.select({ id: moodboards.id }).from(moodboards)
      .where(scope).for("update");
    if (rows.length !== input.ids.length) throw new RenderRoomNotFound();
    return tx.update(moodboards).set({ roomType: input.name })
      .where(scope).returning();
  });
}
