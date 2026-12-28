Pod::Spec.new do |s|
  s.name           = 'EverlumenBackgroundTime'
  s.version        = '1.0.0'
  s.summary        = 'Finishes sending photos after the app is put away'
  s.description    = 'Asks iOS for time to finish uploads when the app leaves the screen.'
  s.author         = 'Everlumen'
  s.homepage       = 'https://everlumen.co'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit'

  s.source_files = '**/*.{h,m,mm,swift}'
end
