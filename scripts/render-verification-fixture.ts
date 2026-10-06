/**
 * Disposable signed-in browser verification. Never run in production.
 * The credential file contains only a newly generated synthetic test login,
 * not workspace secrets. Cleanup removes only this fixture's rows and files.
 */
import { randomUUID } from "node:crypto";
import { writeFile, readFile, unlink } from "node:fs/promises";
import bcrypt from "bcrypt";
import { pool } from "../server/db";
import { measuredRoomGLB } from "../test/fixtures/renderFixtures";
import { objectStorageClient, parseObjectPath } from "../server/objectStorage";
if (process.env.NODE_ENV === "production") throw new Error("Development-only verification fixture.");
const fixturePath = "/tmp/render-verification-login.json";
try {
  if (process.argv[2] === "create") {
    const orgId = randomUUID(), userId = randomUUID(), projectId = randomUUID();
    const email = `render-${randomUUID()}@example.invalid`, password = randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);
    await pool.query("BEGIN");
    await pool.query("INSERT INTO organisations(id,name,slug,plan,plan_status) VALUES($1,$2,$3,'enterprise','active')",
      [orgId, "Disposable rendering verification", `render-verification-${orgId}`]);
    await pool.query("INSERT INTO users(id,email,first_name,last_name,password_hash,org_id,onboarding_completed_at,email_verified_at) VALUES($1,$2,'Rendering','Verification',$3,$4,now(),now())",
      [userId, email, passwordHash, orgId]);
    await pool.query("INSERT INTO user_roles(id,user_id,org_id,role) VALUES($1,$2,$3,'admin')", [randomUUID(), userId, orgId]);
    await pool.query("INSERT INTO projects(id,org_id,project_name,client_name,start_date) VALUES($1,$2,'Measured room verification','Synthetic client','2026-10-06')", [projectId, orgId]);
    await pool.query("COMMIT");
    await writeFile(fixturePath, JSON.stringify({ orgId, userId, projectId, email, password }), { mode: 0o600 });
    await writeFile("/tmp/measured-room.glb", measuredRoomGLB());
    console.log("Disposable browser fixture created; login details in /tmp/render-verification-login.json.");
  } else if (process.argv[2] === "cleanup") {
    const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
    const verify = await pool.query("SELECT id FROM organisations WHERE id=$1 AND slug=$2", [fixture.orgId, `render-verification-${fixture.orgId}`]);
    if (!verify.rowCount) throw new Error("Refusing cleanup: fixture organization marker not found.");
    const files = (await pool.query("SELECT rf.resources FROM render_workspace_files rf JOIN render_documents rd ON rd.id=rf.document_id WHERE rd.org_id=$1", [fixture.orgId])).rows;
    for (const file of files) for (const resource of Object.values(file.resources) as { path: string }[]) {
      const { bucketName, objectName } = parseObjectPath(resource.path);
      await objectStorageClient.bucket(bucketName).file(objectName).delete({ ignoreNotFound: true });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM moodboards WHERE org_id=$1", [fixture.orgId]);
      await client.query("DELETE FROM render_revisions WHERE document_id IN (SELECT id FROM render_documents WHERE org_id=$1)", [fixture.orgId]);
      await client.query("DELETE FROM render_workspace_files WHERE document_id IN (SELECT id FROM render_documents WHERE org_id=$1)", [fixture.orgId]);
      await client.query("DELETE FROM render_documents WHERE org_id=$1", [fixture.orgId]);
      await client.query("DELETE FROM user_project_feature_permissions WHERE org_id=$1", [fixture.orgId]);
      await client.query("DELETE FROM user_project_assignments WHERE org_id=$1", [fixture.orgId]);
      await client.query("DELETE FROM projects WHERE id=$1 AND org_id=$2", [fixture.projectId, fixture.orgId]);
      await client.query("DELETE FROM user_roles WHERE user_id=$1", [fixture.userId]);
      await client.query("DELETE FROM users WHERE id=$1", [fixture.userId]);
      await client.query("DELETE FROM organisations WHERE id=$1", [fixture.orgId]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
    await unlink(fixturePath); await unlink("/tmp/measured-room.glb");
    console.log("Disposable verification data and uploaded objects removed.");
  } else throw new Error("Use create or cleanup.");
} finally { await pool.end(); }
