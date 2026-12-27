Pod::Spec.new do |s|
  s.name           = 'EverlumenDualCamera'
  s.version        = '1.0.0'
  s.summary        = 'Both cameras at once for walkthroughs'
  s.description    = 'Records the back camera with the front camera in a small window over it, as one video.'
  s.author         = 'Everlumen'
  s.homepage       = 'https://everlumen.co'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit', 'AVFoundation', 'CoreImage', 'CoreMedia', 'CoreVideo'

  s.source_files = '**/*.{h,m,mm,swift}'
end
