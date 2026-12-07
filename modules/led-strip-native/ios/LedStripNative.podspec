Pod::Spec.new do |s|
  s.name           = 'LedStripNative'
  s.version        = '1.0.0'
  s.summary        = 'Native helpers for Universal LED Strip Remote (iOS: short TCP requests)'
  s.description    = 'iOS side of the local Expo module: short TCP requests. Infrared and widgets are Android only.'
  s.author         = 'Rollando Studio'
  s.homepage       = 'https://github.com/guillaumerollando/universal-led-strip-remote'
  s.license        = { :type => 'GPL-3.0-only' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
