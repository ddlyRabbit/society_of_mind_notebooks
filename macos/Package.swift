// swift-tools-version: 5.10
import PackageDescription
let package = Package(name:"NotebooksMac",platforms:[.macOS("13.3")],dependencies:[.package(path:"../ios/App/NativeWhisper-SPM"),.package(path:"../ios/App/NativeQwen-SPM"),.package(url:"https://github.com/google/GoogleSignIn-iOS",exact:"9.0.0")],targets:[.executableTarget(name:"NotebooksMac",dependencies:[.product(name:"NativeWhisper",package:"NativeWhisper-SPM"),.product(name:"NativeQwen",package:"NativeQwen-SPM"),.product(name:"GoogleSignIn",package:"GoogleSignIn-iOS")])])
