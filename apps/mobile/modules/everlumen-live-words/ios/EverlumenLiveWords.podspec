Pod::Spec.new do |s|
  s.name           = 'EverlumenLiveWords'
  s.version        = '1.0.0'
  s.summary        = 'Shows the words of a voice note while it is spoken'
  s.description    = 'Listens beside the voice note recorder and turns speech into text on the phone itself.'
  s.author         = 'Everlumen'
  s.homepage       = 'https://everlumen.co'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'Speech'

  s.source_files = '**/*.{h,m,mm,swift}'
end
