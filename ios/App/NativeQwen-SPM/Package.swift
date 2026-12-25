// swift-tools-version: 5.10
import PackageDescription
let package = Package(name:"NativeQwen",platforms:[.iOS(.v15),.macOS("13.3")],products:[.library(name:"NativeQwen",targets:["SomQwen"])],targets:[.binaryTarget(name:"SomQwen",path:"SomQwen.xcframework")])
