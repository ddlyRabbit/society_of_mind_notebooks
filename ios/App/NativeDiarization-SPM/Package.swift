// swift-tools-version: 5.10
import PackageDescription
let package=Package(name:"NativeDiarization",platforms:[.iOS(.v15),.macOS("13.3")],products:[.library(name:"NativeDiarization",targets:["SomDiarization"])],targets:[
 .binaryTarget(name:"onnxruntime",path:"onnxruntime.xcframework"),
 .target(name:"SomDiarization",dependencies:[.target(name:"onnxruntime",condition:.when(platforms:[.iOS]))],publicHeadersPath:"include",linkerSettings:[.linkedLibrary("c++",.when(platforms:[.iOS])),.linkedFramework("CoreML",.when(platforms:[.iOS]))])
])
