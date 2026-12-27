Pod::Spec.new do |s|
  s.name           = 'EverlumenMeasure'
  s.version        = '1.0.0'
  s.summary        = "Live measuring with the iPhone's depth sensor"
  s.description    = "Measures between two points on the live camera (ARKit and LiDAR), and takes the photo with its depth."
  s.author         = 'Everlumen'
  s.homepage       = 'https://everlumen.co'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit', 'ARKit', 'SceneKit', 'CoreImage'

  s.source_files = '**/*.{h,m,mm,swift}'
end
