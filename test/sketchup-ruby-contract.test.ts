import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { measuredRoomGLB } from "./fixtures/renderFixtures";
import { validateRenderUpload } from "../server/renderModelValidation";

describe.skipIf(spawnSync("ruby", ["--version"]).status !== 0)("SketchUp helper camera and package contracts (host API doubles)", () => {
  it("converts API inches/Z-up cameras correctly and produces server-readable GLB and OBJ packages", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "pixelcraft-ruby-test-"));
    const glbFile = path.join(folder, "fixture.glb");
    writeFileSync(glbFile, measuredRoomGLB());
    try {
      const script = `
        $LOADED_FEATURES << 'sketchup.rb'
        def file_loaded?(_file); true; end
        load ${JSON.stringify(path.resolve("integrations/sketchup/pixelcraft/main.rb"))}
        Point = Struct.new(:x, :y, :z)
        Camera = Struct.new(:eye, :target, :up, :fov, :height, :aspect_ratio, :persp, :vertical) do
          def perspective?; persp; end
          def fov_is_height?; vertical; end
        end
        camera = Camera.new(Point.new(10,20,30), Point.new(0,0,0), Point.new(0,0,1),60,100,2,true,false)
        model = Struct.new(:active_view, :definitions).new(Struct.new(:camera,:vpwidth,:vpheight).new(camera,1200,600),[Struct.new(:name).new('Sofa')])
        module Sketchup
          class << self; attr_accessor :model; end
          def self.active_model; model; end
        end
        Sketchup.model = model
        module UI
          class << self; attr_accessor :choice; end
          def self.messagebox(*_args); choice; end
        end
        MB_YESNOCANCEL=3; IDYES=6; IDNO=7; IDCANCEL=2
        model.define_singleton_method(:export) do |filename, options = nil|
          @options = options if options
          File.binwrite(filename, filename.end_with?('.glb') ? File.binread(${JSON.stringify(glbFile)}) : "v 0 0 0\\nv 1 0 0\\nv 0 0 1\\nf 1 2 3\\n")
          true
        end
        perspective = PixelcraftScene.metadata(model, 'z')
        camera.persp = false
        orthographic = PixelcraftScene.metadata(model, 'z')
        camera.persp = true
        UI.choice = IDYES
        glb = PixelcraftScene.export_package
        UI.choice = IDNO
        obj = PixelcraftScene.export_package
        puts JSON.generate({perspective: perspective, orthographic: orthographic,
          glb: Base64.strict_encode64(glb), obj: Base64.strict_encode64(obj), options: model.instance_variable_get(:@options)})
      `;
      const output = JSON.parse(execFileSync("ruby", ["-e", script], { encoding: "utf8" }));
      expect(output.perspective.camera.position).toEqual([.254, .762, -.508]);
      expect(output.perspective.camera.up).toEqual([0, 1, 0]);
      expect(output.perspective.camera.fov).toBeCloseTo(32.2042275, 5);
      expect(output.orthographic.camera.orthoHeight).toBeCloseTo(2.54);
      expect(output.options).toMatchObject({ units: "m", swap_yz: false, selectionset_only: false, texture_maps: true });
      const glb = await validateRenderUpload(Buffer.from(output.glb, "base64"), "desktop-glb.zip", "model");
      const obj = await validateRenderUpload(Buffer.from(output.obj, "base64"), "desktop-obj.zip", "model");
      expect(glb.format).toBe("glb"); expect(glb.sketchup?.sourceUpAxis).toBe("y");
      expect(obj.format).toBe("obj"); expect(obj.sketchup?.sourceUpAxis).toBe("z");
      expect(glb.sketchup?.camera).toEqual(output.perspective.camera);
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
});
