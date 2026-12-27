Pod::Spec.new do |s|
  s.name           = 'EverlumenScan'
  s.version        = '1.0.0'
  s.summary        = "The phone's own document scanner and text reader"
  s.description    = "Opens Apple's document camera (VisionKit) and reads text on the device (Vision)."
  s.author         = 'Everlumen'
  s.homepage       = 'https://everlumen.co'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit', 'Vision', 'VisionKit'

  s.source_files = '**/*.{h,m,mm,swift}'
end
