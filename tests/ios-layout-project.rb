# Temporary UI-test project augmentation for the disposable CI simulator only.
# The actual product App target, package graph and source stay unchanged.
require 'xcodeproj'
project=Xcodeproj::Project.open('ios/App/App.xcodeproj')
app=project.targets.find{|t|t.name=='App'} or abort 'Missing App target'
target=project.new_target(:ui_test_bundle,'NotebooksLayoutUITests',:ios,'15.0')
target.add_dependency(app)
group=project.main_group.new_group('LayoutUITests','LayoutUITests')
file=group.new_file('NotebooksLayoutUITests.swift')
target.source_build_phase.add_file_reference(file)
target.build_configurations.each do |cfg|
  cfg.build_settings['PRODUCT_BUNDLE_IDENTIFIER']='co.societyofmind.notebooks.layoutuitests'
  cfg.build_settings['TEST_TARGET_NAME']='App'
  cfg.build_settings['GENERATE_INFOPLIST_FILE']='YES'
  cfg.build_settings['SWIFT_VERSION']='5.0'
  cfg.build_settings['TARGETED_DEVICE_FAMILY']='1,2'
  cfg.build_settings['CODE_SIGN_STYLE']='Manual'
end
project.save
scheme=Xcodeproj::XCScheme.new
scheme.add_build_target(app)
scheme.add_test_target(target)
scheme.set_launch_target(app)
scheme.test_action.build_configuration='Debug'
scheme.save_as('ios/App/App.xcodeproj','NotebooksLayoutCI',true)
