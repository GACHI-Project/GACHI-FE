Pod::Spec.new do |s|
  s.name = 'GachiPdfPreview'
  s.version = '1.0.0'
  s.summary = 'Renders the first page of a local PDF for the GACHI scan screen.'
  s.homepage = 'https://github.com/GACHI-Project/GACHI-FE'
  s.author = 'GACHI'
  s.source = { git: 'https://github.com/GACHI-Project/GACHI-FE.git' }
  s.platform = :ios, '15.1'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
