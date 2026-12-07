import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ignoreFile = path.resolve(".replitignore");
function excluded(file: string) {
  const result = spawnSync("git", ["-c", `core.excludesFile=${ignoreFile}`, "check-ignore", "--no-index", "-q", file]);
  if (result.status !== 0 && result.status !== 1) throw new Error(result.stderr.toString());
  return result.status === 0;
}

describe("lean publishing package", () => {
  it("retains every attached asset referenced by application and seed code", () => {
    const referenced = new Set<string>();
    const sourceFiles = execFileSync("git", ["ls-files", "-z", "client", "server", "shared", "scripts", "tools"], { encoding: "utf8" })
      .split("\0").filter(file => /\.(ts|tsx|js|jsx|mjs|json|css|html)$/.test(file));
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(/(?:attached_assets\/|@assets\/)([^"'`\s)]+)/g)) referenced.add(match[1]);
      for (const match of text.matchAll(/['"]attached_assets['"]\s*,\s*['"]([^'"]+)['"]/g)) referenced.add(match[1]);
    }
    expect(referenced.size).toBeGreaterThanOrEqual(5);
    for (const name of referenced) {
      const file = `attached_assets/${name}`;
      expect(fs.existsSync(file), file).toBe(true);
      expect(excluded(file), `${file} must reach the published app`).toBe(false);
    }
  });
  it("omits chat attachments and development folders but keeps runtime files", () => {
    for (const file of [
      "attached_assets/Screenshot_2026-12-07_at_11.39.46_PM_1796666993523.png",
      "attached_assets/future-chat-upload.pdf", ".local/state/example", ".agents/memory/MEMORY.md",
      ".cache/example", "generated-artifacts/example.png",
    ]) expect(excluded(file), file).toBe(true);
    for (const file of ["server/index.ts", "shared/schema.ts", "migrations/0000_baseline.sql", "package.json", "package-lock.json", "uploads/existing-document.pdf"]) {
      expect(excluded(file), file).toBe(false);
    }
    // These must not be filtered from the image after the build installs/generates them.
    const rules = fs.readFileSync(ignoreFile, "utf8");
    expect(rules).not.toMatch(/^\/?(?:node_modules|dist)\/?\s*$/m);
  });
});
