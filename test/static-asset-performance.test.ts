import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import supertest from "supertest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { serveStatic } from "../server/vite";

describe("production static asset delivery", () => {
  const app = express();
  const directory = mkdtempSync(path.join(tmpdir(), "static-assets-"));
  const script = "console.log('compressed startup asset');\n".repeat(1000);

  beforeAll(() => {
    mkdirSync(path.join(directory, "assets"));
    writeFileSync(path.join(directory, "assets", "index-testhash.js"), script);
    writeFileSync(path.join(directory, "index.html"), "<!doctype html><html>App</html>");
    // Existing API routes must not be affected by static compression middleware.
    app.get("/api/example", (_req, res) => res.json({ ok: true }));
    serveStatic(app, directory);
  });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  it("compresses JavaScript and caches content-hashed assets", async () => {
    const response = await supertest(app).get("/assets/index-testhash.js")
      .set("Accept-Encoding", "gzip").expect(200);
    expect(response.headers["content-encoding"]).toBe("gzip");
    expect(response.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(response.text).toBe(script);
  });

  it("keeps HTML fresh after publishing and preserves existing APIs", async () => {
    const html = await supertest(app).get("/progress-reports").expect(200);
    expect(html.headers["cache-control"]).toBe("no-cache, no-store, must-revalidate");
    const api = await supertest(app).get("/api/example").expect(200);
    expect(api.body).toEqual({ ok: true });
  });
});
