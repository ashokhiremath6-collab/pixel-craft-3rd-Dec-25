import { describe, expect, it } from "vitest";
import { Matrix4, Euler, Vector3 } from "three";
import { mkdtemp, writeFile, mkdir, readFile, symlink, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BASIS, blenderMatrix, blenderPoint, outputSize, validateBundle, validateGLBCompatibility } from "../tools/offline-render/contract";
import { readLocalInput, sha256, stageInputs } from "../tools/offline-render/inputs";
import { runLocal, execute } from "../tools/offline-render/cli";
import { APPROVED_RECIPE_SHA256 } from "../tools/offline-render/contract";
import { measuredRoomGLB, measuredScene as sceneFixture, renderIds } from "./fixtures/renderFixtures";

export function localBundle() {
  return {
    version: 1, revision: { id: "11111111-1111-4111-8111-111111111110", documentId: "11111111-1111-4111-8111-111111111111",
      status: "accepted", manifest: sceneFixture() },
    files: [{ id: renderIds.source, name: "Measured room", kind: "model", format: "glb", root: "room.glb",
      resources: { "room.glb": { path: "room.glb", sha256: sha256(measuredRoomGLB()) } }, originals: [] }],
  };
}
describe("offline final render contract", () => {
  it("rotates Y-up to Z-up without reflection or dimensional changes", () => {
    expect(blenderPoint([2, 3, 4])).toEqual(expect.arrayContaining([2]));
    const p = blenderPoint([2, 3, 4]);
    expect(p[1]).toBeCloseTo(-4); expect(p[2]).toBeCloseTo(3);
    expect(BASIS.determinant()).toBeCloseTo(1);
    const a = [4, 3, -7], b = [-9, 2, 5];
    expect(new Vector3(...blenderPoint(a)).distanceTo(new Vector3(...blenderPoint(b))))
      .toBeCloseTo(new Vector3(...a).distanceTo(new Vector3(...b)));
  });
  it("preserves nested XYZ rotation, translation, unit scaling and negative scale", () => {
    for (const unit of [1, .01, .001, .0254, .3048]) {
      // Build a noncommutative parent × child transform explicitly.
      const parent = new Matrix4().makeRotationFromEuler(new Euler(.1, .5, -.8, "XYZ"));
      parent.setPosition(1, 2, 3);
      const child = new Matrix4().makeRotationFromEuler(new Euler(-.4, .2, .6, "XYZ"));
      child.scale(new Vector3(-unit * 2, unit * 3, unit));
      const world = parent.multiply(child);
      const v = new Vector3(.7, -2, 8);
      const expected = v.clone().applyMatrix4(world).applyMatrix4(BASIS);
      const actual = v.clone().applyMatrix4(new Matrix4().fromArray(blenderMatrix(world.toArray())));
      expect(actual.distanceTo(expected)).toBeLessThan(1e-10);
    }
  });
  it("locks the accepted vertical camera projection and exact export rounding", () => {
    expect(outputSize(sceneFixture().camera)).toEqual({ width: 2048, height: 1152 });
    expect(outputSize({ ...sceneFixture().camera, aspect: .333 })).toEqual({ width: 682, height: 2048 });
  });
  it("requires an accepted verified scene, valid file kinds and camera basis", () => {
    expect(validateBundle(localBundle()).revision.manifest).toEqual(sceneFixture());
    const pending = localBundle(); pending.revision.status = "candidate";
    expect(() => validateBundle(pending)).toThrow();
    const bad = localBundle(); bad.revision.manifest.unitsConfirmed = false;
    expect(() => validateBundle(bad)).toThrow(/Confirm model units/);
    bad.revision.manifest = sceneFixture(); bad.revision.manifest.camera.up = [5, 4, 6];
    // Camera direction is [-5,-4,-6].
    expect(() => validateBundle(bad)).toThrow(/parallel/);
    const duplicate = localBundle(); duplicate.files.push(duplicate.files[0]);
    expect(() => validateBundle(duplicate)).toThrow(/Duplicate/);
    const original = localBundle();
    original.revision.manifest.measurements[0].label = "  Room width  ";
    (original.revision.manifest as any).retainedMetadata = { ownerNote: "Synthetic source value" };
    expect(JSON.stringify(validateBundle(original).revision.manifest)).toBe(JSON.stringify(original.revision.manifest));
  });
  it("pins the exact approved recipe bytes, not just selected settings", async () => {
    expect(sha256(await readFile("tools/offline-render/recipe.json"))).toBe(APPROVED_RECIPE_SHA256);
  });
  it("kills cancelled local processes and retains cancelled attempts separately", async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), "offline-cancel-"));
    const controller = new AbortController();
    const pending = execute(process.execPath, ["-e", "setTimeout(()=>{},10000)"], path.join(base, "cancel.log"), 15000, controller.signal);
    setTimeout(() => controller.abort(), 30);
    await expect(pending).rejects.toThrow(/cancelled/);
    const alreadyCancelled = new AbortController(); alreadyCancelled.abort();
    await expect(runLocal(path.join(base, "unread.json"), base, "/unused/blender", "/unused/chromium", alreadyCancelled.signal)).rejects.toThrow(/retained/);
    const run = (await readdir(base)).find(name => name !== "cancel.log")!;
    const record = JSON.parse(await readFile(path.join(base, run, "record.json"), "utf8"));
    expect(record.status).toBe("cancelled");
  });
  it("enumerates tested extensions and rejects even undeclared unsupported conversions", () => {
    for (const ext of ["KHR_materials_unlit", "KHR_materials_clearcoat", "KHR_materials_ior", "KHR_materials_emissive_strength", "KHR_texture_transform", "KHR_mesh_quantization"]) {
      expect(validateGLBCompatibility(measuredRoomGLB({ extensionsUsed: [ext] }))).toEqual([ext]);
    }
    for (const ext of ["KHR_materials_transmission", "KHR_materials_volume", "KHR_materials_sheen", "KHR_materials_iridescence", "KHR_materials_anisotropy", "KHR_draco_mesh_compression", "KHR_lights_punctual"]) {
      expect(() => validateGLBCompatibility(measuredRoomGLB({ materials: [{ extensions: { [ext]: {} } }] }))).toThrow(ext);
    }
    expect(() => validateGLBCompatibility(measuredRoomGLB({ animations: [{}] }))).toThrow(/Animated/);
    expect(() => validateGLBCompatibility(measuredRoomGLB({ meshes: [{ primitives: [{ mode: 1 }] }] }))).toThrow(/triangle/);
  });
  it("verifies bytes, rejects traversal and symlink escapes, and never rewrites sources", async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), "offline-input-"));
    const bytes = measuredRoomGLB();
    await writeFile(path.join(base, "room.glb"), bytes);
    expect(await readLocalInput(base, "room.glb", sha256(bytes))).toEqual(bytes);
    await expect(readLocalInput(base, "room.glb", "0".repeat(64))).rejects.toThrow(/digest mismatch/);
    await expect(readLocalInput(base, "../room.glb", sha256(bytes))).rejects.toThrow(/unsafe/);
    await symlink("/etc/hosts", path.join(base, "escape"));
    await expect(readLocalInput(base, "escape", "0".repeat(64))).rejects.toThrow(/escapes/);
    const result = path.join(base, "result"); await mkdir(result);
    const bundle = validateBundle(localBundle());
    const staged = await stageInputs(bundle, base, result);
    expect(staged.digests).toHaveLength(1);
    expect(staged.routes.size).toBe(1);
    expect(await readFile(path.join(base, "room.glb"))).toEqual(bytes);
    expect(sha256(await readFile(path.join(result, staged.digests[0].path)))).toBe(sha256(bytes));
  });
});
