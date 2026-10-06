import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import sharp from "sharp";
import type { SceneManifest } from "../../shared/renderWorkspace";
import { ADAPTER_VERSION, BLENDER_VERSION, THREE_VERSION, APPROVED_RECIPE_SHA256, validateBundle, outputSize, type SceneSnapshot } from "./contract";
import { sha256, stageInputs } from "./inputs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const adapterSources = [
  "tools/offline-render/contract.ts", "tools/offline-render/inputs.ts", "tools/offline-render/snapshot.ts",
  "tools/offline-render/cli.ts", "tools/offline-render/cycles.py", "tools/offline-render/recipe.json",
  "shared/renderWorkspace.ts", "client/src/lib/sceneRenderer.ts", "server/renderModelValidation.ts", "package-lock.json",
];
export async function execute(command: string, args: string[], log: string, timeout = 20 * 60 * 1000, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command, args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const chunks: Buffer[] = []; let size = 0, timedOut = false;
    const cancel = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch {} };
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, "SIGKILL"); } catch {} }, timeout);
    const collect = (data: Buffer) => {
      size += data.length;
      if (size <= 8 * 1024 * 1024) chunks.push(data);
      else { try { process.kill(-child.pid!, "SIGKILL"); } catch {} }
    };
    child.stdout.on("data", collect); child.stderr.on("data", collect);
    child.on("error", error => { clearTimeout(timer); signal?.removeEventListener("abort", cancel); reject(error); });
    child.on("close", async code => {
      clearTimeout(timer); signal?.removeEventListener("abort", cancel);
      const text = Buffer.concat(chunks).toString();
      try {
        await writeFile(log, text, { mode: 0o600 });
        if (signal?.aborted) reject(new Error("Local render cancelled."));
        else if (code || timedOut || size > 8 * 1024 * 1024) reject(new Error(timedOut ? `Command exceeded the ${Math.round(timeout / 1000)}-second local deadline.` : `Command failed (${code}); see ${path.basename(log)}`));
        else resolve(text);
      } catch (error) { reject(error); }
    });
  });
}
export async function captureLocalScene(
  manifest: SceneManifest,
  staged: Awaited<ReturnType<typeof stageInputs>>,
  browserExecutable: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const compiled = await build({
    entryPoints: [path.join(here, "snapshot.ts")], bundle: true, write: false, format: "iife",
    platform: "browser", tsconfig: path.join(repo, "tsconfig.json"),
  });
  const server = createServer((request, response) => {
    const url = request.url ?? "";
    const entry = staged.routes.get(url);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", "default-src 'self' blob: data:; script-src 'self'; connect-src 'self' blob: data:; img-src 'self' blob: data:; style-src 'unsafe-inline'; worker-src 'none'");
    if (url === "/") {
      response.setHeader("Content-Type", "text/html");
      response.end('<!doctype html><meta charset="utf-8"><title>Local scene capture</title><script src="/adapter.js"></script>');
    } else if (url === "/adapter.js") {
      response.setHeader("Content-Type", "text/javascript"); response.end(compiled.outputFiles[0].contents);
    } else if (entry) {
      response.setHeader("Content-Type", entry.mime); response.end(entry.bytes);
    } else { response.writeHead(404); response.end("Not in local input allowlist"); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  const origin = `http://127.0.0.1:${address.port}`;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ executablePath: browserExecutable, headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-background-networking"] });
    const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
    page.setDefaultTimeout(120000);
    await page.route("**/*", route => {
      const url = route.request().url();
      if (url.startsWith(origin + "/") || url.startsWith("blob:") || url.startsWith("data:")) return route.continue();
      return route.abort("blockedbyclient");
    });
    const blocked: string[] = [];
    page.on("requestfailed", request => blocked.push(`${request.url()} (${request.failure()?.errorText})`));
    await page.goto(origin, { waitUntil: "load" });
    const descriptors = staged.descriptors.map(f => ({
      ...f, url: origin + f.url, resources: Object.fromEntries(Object.entries(f.resources).map(([name, url]) => [name, origin + url])),
    }));
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let cancel: (() => void) | undefined;
    let snapshot: SceneSnapshot;
    try {
      snapshot = await Promise.race([
        page.evaluate(async ({ manifest, files }) => (window as any).assembleSnapshot(manifest, files), { manifest, files: descriptors }),
        new Promise<never>((_, reject) => {
          deadline = setTimeout(() => reject(new Error("Scene capture exceeded 120 seconds.")), 120000);
          cancel = () => reject(new Error("Local render cancelled."));
          signal?.addEventListener("abort", cancel, { once: true });
          if (signal?.aborted) cancel();
        }),
      ]) as SceneSnapshot;
    } finally {
      if (deadline) clearTimeout(deadline);
      if (cancel) signal?.removeEventListener("abort", cancel);
    }
    if (blocked.length) throw new Error(`Scene capture requested unavailable resources: ${blocked.join("; ")}`);
    return { snapshot, browserVersion: browser.version() };
  } finally {
    await browser?.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}
export async function runLocal(bundlePath: string, outputRoot: string, blender: string, browser: string, signal?: AbortSignal) {
  const runId = randomUUID();
  const result = path.join(path.resolve(outputRoot), runId);
  await mkdir(result, { recursive: true, mode: 0o700 });
  const record: Record<string, unknown> = { version: 1, runId, status: "pending", startedAt: new Date().toISOString(),
    provenance: "local-only; not a server-attested worker receipt", adapter: ADAPTER_VERSION };
  const save = () => writeFile(path.join(result, "record.json"), JSON.stringify(record, null, 2), { mode: 0o600 });
  await save();
  try {
    signal?.throwIfAborted();
    const bundleBytes = await readFile(bundlePath);
    await writeFile(path.join(result, "bundle.json"), bundleBytes, { flag: "wx", mode: 0o600 });
    const bundle = validateBundle(JSON.parse(bundleBytes.toString()));
    record.revisionId = bundle.revision.id; record.documentId = bundle.revision.documentId;
    record.bundleDigest = sha256(bundleBytes);
    const manifestBytes = JSON.stringify(bundle.revision.manifest);
    await writeFile(path.join(result, "manifest.json"), manifestBytes, { flag: "wx", mode: 0o600 });
    record.manifestDigest = sha256(manifestBytes);
    const recipeBytes = await readFile(path.join(here, "recipe.json"));
    if (sha256(recipeBytes) !== APPROVED_RECIPE_SHA256) throw new Error("Appearance recipe bytes differ from the approved pin.");
    const recipe = JSON.parse(recipeBytes.toString());
    if (recipe.id !== "local-cycles-standard-v1" || recipe.adapter !== ADAPTER_VERSION || recipe.blenderVersion !== BLENDER_VERSION ||
        recipe.samples !== 128 || recipe.maxBounces !== 8 || recipe.seed !== 0 || recipe.denoising !== false || recipe.exportLongEdge !== 2048 ||
        recipe.engine !== "CYCLES" || recipe.device !== "CPU" || recipe.viewTransform !== "Standard" || recipe.look !== "None" || recipe.gamma !== 1) {
      throw new Error("Recipe is not the approved pinned initial recipe.");
    }
    await writeFile(path.join(result, "recipe.json"), recipeBytes, { flag: "wx", mode: 0o600 });
    record.recipeDigest = sha256(recipeBytes);
    const sourceDigests: Record<string, string> = {};
    for (const source of adapterSources) {
      const bytes = await readFile(path.join(repo, source));
      sourceDigests[source] = sha256(bytes);
      await mkdir(path.dirname(path.join(result, "adapter", source)), { recursive: true });
      await writeFile(path.join(result, "adapter", source), bytes, { flag: "wx", mode: 0o600 });
    }
    record.adapterSourceDigests = sourceDigests;
    record.adapterDigest = sha256(JSON.stringify(sourceDigests));
    const threePackage = JSON.parse(await readFile(path.join(repo, "node_modules/three/package.json"), "utf8"));
    if (threePackage.version !== THREE_VERSION) throw new Error(`Expected Three.js ${THREE_VERSION}.`);
    record.threeVersion = threePackage.version;
    const version = await execute(blender, ["--version"], path.join(result, "blender-version.log"), 30000, signal);
    if (!new RegExp(`^Blender ${BLENDER_VERSION.replaceAll(".", "\\.")}(?:\\s|$)`).test(version)) throw new Error(`Blender must be exactly ${BLENDER_VERSION}.`);
    record.rendererVersion = version.trim();
    record.rendererExecutableDigest = sha256(await readFile(blender));
    record.browserExecutableDigest = sha256(await readFile(browser));
    const staged = await stageInputs(bundle, path.dirname(path.resolve(bundlePath)), result);
    signal?.throwIfAborted();
    record.inputDigests = staged.digests; record.extensions = staged.extensions;
    await save();
    const { snapshot, browserVersion } = await captureLocalScene(bundle.revision.manifest, staged, browser, signal);
    record.browserVersion = browserVersion;
    // Random Three UUIDs do not identify content. The snapshot digest binds the exact assembled result.
    for (const texture of snapshot.textures) {
      const bytes = Buffer.from(texture.png, "base64");
      await mkdir(path.join(result, "textures"), { recursive: true });
      await writeFile(path.join(result, "textures", `${texture.id}.png`), bytes, { flag: "wx", mode: 0o600 });
      texture.png = `textures/${texture.id}.png`;
    }
    const snapshotBytes = JSON.stringify(snapshot);
    await writeFile(path.join(result, "snapshot.json"), snapshotBytes, { flag: "wx", mode: 0o600 });
    record.snapshotDigest = sha256(snapshotBytes);
    record.textureDigests = Object.fromEntries(await Promise.all(snapshot.textures.map(async t => [t.png, sha256(await readFile(path.join(result, t.png)))])));
    await save();
    await execute(blender, ["--background", "--factory-startup", "--disable-autoexec", "--threads", "2", "--python-exit-code", "1",
      "--python", path.join(result, "adapter/tools/offline-render/cycles.py"), "--", result], path.join(result, "cycles.log"), 20 * 60 * 1000, signal);
    signal?.throwIfAborted();
    const final = await readFile(path.join(result, "final.png"));
    const metadata = await sharp(final).metadata();
    const expected = outputSize(bundle.revision.manifest.camera);
    if (metadata.format !== "png" || metadata.width !== expected.width || metadata.height !== expected.height) throw new Error("Renderer output dimensions/format differ from accepted export.");
    const receiptBytes = await readFile(path.join(result, "receipt.json"));
    const receipt = JSON.parse(receiptBytes.toString());
    if (receipt.adapter !== ADAPTER_VERSION || receipt.blenderVersion !== BLENDER_VERSION ||
        receipt.snapshotDigest !== record.snapshotDigest || receipt.recipeDigest !== record.recipeDigest ||
        receipt.outputDigest !== sha256(final)) throw new Error("Local renderer receipt does not match this run.");
    record.receiptDigest = sha256(receiptBytes); record.outputDigest = sha256(final);
    record.output = "final.png"; record.status = "complete";
    return result;
  } catch (error) {
    record.status = signal?.aborted ? "cancelled" : "failed"; record.error = error instanceof Error ? error.message : String(error);
    throw new Error(`Local render failed; inputs and failure record retained at ${result}: ${record.error}`);
  } finally {
    record.finishedAt = new Date().toISOString(); await save();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [bundle, outputs, blender, browser] = process.argv.slice(2);
  if (!bundle || !outputs || !blender || !browser) {
    console.error("Usage: npx tsx tools/offline-render/cli.ts BUNDLE.json OUTPUT_DIRECTORY /absolute/path/to/blender /absolute/path/to/chromium");
    process.exitCode = 1;
  } else if (!path.isAbsolute(blender) || !path.isAbsolute(browser)) {
    console.error("Use absolute executable paths."); process.exitCode = 1;
  } else {
    const controller = new AbortController();
    const cancel = () => controller.abort(new Error("Local render cancelled."));
    process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
    runLocal(path.resolve(bundle), outputs, blender, browser, controller.signal).then(result => console.log(`Local final saved separately: ${result}`))
      .catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
