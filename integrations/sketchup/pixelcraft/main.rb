require 'sketchup.rb'
require 'json'
require 'base64'
require 'zlib'
require 'tmpdir'
require 'uri'

module PixelcraftScene
  MAX_BYTES = 50 * 1024 * 1024
  CHUNK_CHARS = 256 * 1024
  DEFAULT_URL = 'https://olympikdesign.com'

  def self.vector(value, metres = false)
    factor = metres ? 0.0254 : 1.0 # SketchUp API lengths are always inches.
    [value.x * factor, value.z * factor, -value.y * factor]
  end

  def self.metadata(model, up_axis)
    view = model.active_view
    camera = view.camera
    aspect = camera.aspect_ratio.to_f
    aspect = view.vpwidth.to_f / view.vpheight if aspect <= 0 && view.vpheight > 0
    raise 'Open a normal-sized SketchUp view before exporting.' unless aspect.between?(0.1, 10.0)
    fov = camera.perspective? ? camera.fov.to_f : 45.0
    if camera.perspective? && !camera.fov_is_height?
      fov = 2 * Math.atan(Math.tan(fov * Math::PI / 360) / aspect) * 180 / Math::PI
    end
    {
      version: 1, format: 'pixelcraft-sketchup', sourceUnits: 'm', sourceUpAxis: up_axis,
      camera: { type: camera.perspective? ? 'perspective' : 'orthographic',
        position: vector(camera.eye, true), target: vector(camera.target, true), up: vector(camera.up),
        aspect: aspect, fov: fov, orthoHeight: camera.perspective? ? 8.0 : camera.height.to_f * 0.0254 },
      componentNames: model.definitions.map { |definition| definition.name.to_s[0, 150] }.uniq.first(500)
    }
  end

  def self.zip(entries)
    output = ''.b
    directory = ''.b
    entries.each do |name, data|
      name = name.b
      data = data.b
      offset = output.bytesize
      crc = Zlib.crc32(data)
      output << [0x04034b50, 20, 0, 0, 0, 33, crc, data.bytesize, data.bytesize, name.bytesize, 0].pack('VvvvvvVVVvv') << name << data
      directory << [0x02014b50, 20, 20, 0, 0, 0, 33, crc, data.bytesize, data.bytesize,
        name.bytesize, 0, 0, 0, 0, 0, offset].pack('VvvvvvvVVVvvvvvVV') << name
      raise 'Export exceeds 50 MB. Simplify the model/textures and retry; nothing was sent.' if output.bytesize > MAX_BYTES
    end
    result = output + directory + [0x06054b50, 0, 0, entries.length, entries.length,
      directory.bytesize, output.bytesize, 0].pack('VvvvvVVv')
    raise 'Export exceeds 50 MB; nothing was sent.' if result.bytesize > MAX_BYTES
    result
  end

  def self.export_package
    model = Sketchup.active_model
    raise 'Open the intended SketchUp model first.' unless model
    glb = UI.messagebox('Export GLB to preserve supported material detail? This requires a recent SketchUp version. Choose No for OBJ compatibility; OBJ does not preserve advanced PBR materials.', MB_YESNOCANCEL)
    raise 'Export cancelled; nothing was sent.' if glb == IDCANCEL
    use_glb = glb == IDYES
    Dir.mktmpdir('pixelcraft-export-') do |folder|
      extension = use_glb ? 'glb' : 'obj'
      filename = File.join(folder, "scene.#{extension}")
      options = { units: 'm', triangulated_faces: true, doublesided_faces: false,
        edges: false, texture_maps: true, swap_yz: false, selectionset_only: false, show_summary: false }
      exported = use_glb ? model.export(filename) : model.export(filename, options)
      raise "SketchUp could not export #{extension.upcase}. Check your version/licence and retry with a supported export; nothing was sent." unless exported && File.file?(filename)
      files = Dir.glob(File.join(folder, '**', '*')).select { |item| File.file?(item) }
      raise 'Export has too many resources; maximum 149 plus camera metadata.' if files.length > 149
      entries = files.map do |file|
        raise 'Export resource exceeds 50 MB; nothing was sent.' if File.size(file) > MAX_BYTES
        [file.delete_prefix(folder + File::SEPARATOR).tr('\\', '/'), File.binread(file)]
      end
      entries << ['pixelcraft.json', JSON.generate(metadata(model, use_glb ? 'y' : 'z'))]
      zip(entries)
    end
  end

  def self.emit(event, detail)
    @dialog.execute_script("window.dispatchEvent(new CustomEvent(#{JSON.generate(event)}, {detail: #{JSON.generate(detail)}}));")
  end

  def self.open
    if @dialog && @dialog.visible?
      @dialog.bring_to_front
      return
    end
    result = UI.inputbox(['Trusted Pixelcraft app URL'], [Sketchup.read_default('Pixelcraft', 'app_url', DEFAULT_URL)], 'Send to Pixelcraft')
    return unless result
    url = URI.parse(result[0].strip)
    unless url.scheme == 'https' && url.host && !url.userinfo && !url.query && !url.fragment && ['', '/'].include?(url.path)
      UI.messagebox('Enter only the HTTPS address of your trusted Pixelcraft app. No files have been sent.')
      return
    end
    Sketchup.write_default('Pixelcraft', 'app_url', url.to_s)
    @dialog = UI::HtmlDialog.new(dialog_title: 'Pixelcraft · Send current SketchUp view',
      preferences_key: 'PixelcraftScene', scrollable: true, resizable: true, width: 1200, height: 850,
      style: UI::HtmlDialog::STYLE_DIALOG)
    @dialog.add_action_callback('pixelcraft_export') do |_context|
      begin
        # Only a click in the signed-in app triggers export; opening this dialog does not send a model.
        package = export_package
        @encoded = Base64.strict_encode64(package)
        @export_id = "#{Time.now.to_i}-#{rand(1_000_000)}"
        emit('pixelcraft-export-ready', { id: @export_id, name: 'SketchUp-current-view.zip',
          bytes: package.bytesize, chunks: (@encoded.length.to_f / CHUNK_CHARS).ceil })
      rescue => error
        @encoded = nil
        emit('pixelcraft-export-error', { message: error.message })
      end
    end
    @dialog.add_action_callback('pixelcraft_chunk') do |_context, id, index|
      if @encoded && id == @export_id && index.to_i >= 0 && index.to_i < (@encoded.length.to_f / CHUNK_CHARS).ceil
        emit('pixelcraft-export-chunk', { id: id, index: index.to_i, data: @encoded[index.to_i * CHUNK_CHARS, CHUNK_CHARS] })
      end
    end
    @dialog.add_action_callback('pixelcraft_release') { |_context| @encoded = nil; @export_id = nil }
    @dialog.set_on_closed { @encoded = nil; @export_id = nil; @dialog = nil }
    @dialog.set_url("#{url.to_s.sub(%r{/$}, '')}/ai-renders?import=sketchup")
    @dialog.show
  rescue => error
    UI.messagebox("Pixelcraft could not open: #{error.message}")
  end

  unless file_loaded?(__FILE__)
    UI.menu('Extensions').add_item('Send to Pixelcraft') { open }
    file_loaded(__FILE__)
  end
end
