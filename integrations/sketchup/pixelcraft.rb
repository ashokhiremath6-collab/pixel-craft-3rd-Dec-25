require 'sketchup.rb'
require 'extensions.rb'

module PixelcraftScene
  unless file_loaded?(__FILE__)
    extension = SketchupExtension.new('Pixelcraft Scene Exporter', 'pixelcraft/main')
    extension.description = 'Send original geometry, materials and the current view to your Pixelcraft project.'
    extension.version = '1.0.0'
    extension.creator = 'Pixelcraft Designs'
    Sketchup.register_extension(extension, true)
    file_loaded(__FILE__)
  end
end
