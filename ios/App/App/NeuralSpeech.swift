import Foundation
import CoreML
import whisper

/// The larger half of transcription on the Neural Engine, which leaves the graphics chip free and the battery
/// alone. Its model is made on this device from the speech model that is already here (see ios/neural), so
/// nothing more is downloaded. It is used only after it wrote the same words here and was not slower.
struct NeuralSpeechState: Codable {
    var stamp: String, use = false, same = false, failed = false
    var ms = 0, otherMs = 0, firstMs = 0
    init(stamp: String) { self.stamp = stamp }
}
@available(iOS 17.0, macOS 14.0, *)
enum NeuralSpeech {
    static let exists: Bool = {
        #if targetEnvironment(simulator)
        // The Simulator has none. A test may ask for it all the same: Core ML then answers on the processor.
        return ProcessInfo.processInfo.environment["SOM_TEST_NEURAL"] == "1"
        #else
        return MLComputeDevice.allComputeDevices.contains { if case .neuralEngine = $0 { return true }; return false }
        #endif
    }()
    /// iOS prepares it anew after an update, so the check is repeated then.
    private static var stamp: String { let v = ProcessInfo.processInfo.operatingSystemVersion; return "1-\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)" }
    private static func folder() throws -> URL {
        var dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("neural-speech-v1", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues(); values.isExcludedFromBackup = true; try dir.setResourceValues(values)
        return dir
    }
    private static func model() throws -> URL { try folder().appendingPathComponent("encoder.mlmodelc", isDirectory: true) }
    static func state() -> NeuralSpeechState? {
        guard let file = try? folder().appendingPathComponent("state.json"), let data = try? Data(contentsOf: file), data.count < 4096,
              let state = try? JSONDecoder().decode(NeuralSpeechState.self, from: data), state.stamp == stamp else { return nil }
        return state
    }
    static func fresh() -> NeuralSpeechState { NeuralSpeechState(stamp: stamp) }
    static func keep(_ state: NeuralSpeechState) {
        guard let folder = try? folder(), let data = try? JSONEncoder().encode(state) else { return }
        try? data.write(to: folder.appendingPathComponent("state.json"), options: .atomic)
        if !state.use { try? FileManager.default.removeItem(at: folder.appendingPathComponent("encoder.mlmodelc")) }
    }
    static func gaveUp() { var now = state() ?? fresh(); now.use = false; now.failed = true; keep(now) }
    /// The model to use, once it has proved itself here.
    static var ready: String? { guard exists, state()?.use == true, let path = try? model().path, FileManager.default.fileExists(atPath: path) else { return nil }; return path }

    static func make(from speech: URL) throws -> String {
        let home = try folder(), files = FileManager.default
        let room = try home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage ?? 0
        guard room > 2_500_000_000, let program = Bundle.main.url(forResource: "speech", withExtension: "program"), let map = Bundle.main.url(forResource: "speech", withExtension: "map") else { throw CocoaError(.fileWriteOutOfSpace) }
        let package = home.appendingPathComponent("encoder.mlpackage", isDirectory: true), data = package.appendingPathComponent("Data/com.apple.CoreML", isDirectory: true)
        try? files.removeItem(at: package); defer { try? files.removeItem(at: package) }
        try files.createDirectory(at: data.appendingPathComponent("weights"), withIntermediateDirectories: true)
        try files.copyItem(at: program, to: data.appendingPathComponent("model.mlmodel"))
        let first = "6E1B6E52-0C7D-4B53-9D43-5B1D4E6E0A01", second = "6E1B6E52-0C7D-4B53-9D43-5B1D4E6E0A02"
        try JSONSerialization.data(withJSONObject: ["fileFormatVersion": "1.0.0", "rootModelIdentifier": first, "itemInfoEntries": [
            first: ["author": "com.apple.CoreML", "description": "CoreML Model Specification", "name": "model.mlmodel", "path": "com.apple.CoreML/model.mlmodel"],
            second: ["author": "com.apple.CoreML", "description": "CoreML Model Weights", "name": "weights", "path": "com.apple.CoreML/weights"]]]).write(to: package.appendingPathComponent("Manifest.json"))
        guard som_neural_weights(speech.path, map.path, data.appendingPathComponent("weights/weight.bin").path) == 0 else { throw CocoaError(.fileReadCorruptFile) }
        let compiled = try MLModel.compileModel(at: package), place = try model()
        try? files.removeItem(at: place); try files.moveItem(at: compiled, to: place)
        // The first time iOS prepares it for this Neural Engine, which takes minutes; after that it is quick.
        try autoreleasepool {
            let config = MLModelConfiguration(); config.computeUnits = .cpuAndNeuralEngine
            let ready = try MLModel(contentsOf: place, configuration: config), silence = try MLMultiArray(shape: [1, 128, 3000], dataType: .float32)
            silence.withUnsafeMutableBytes { bytes, _ in _ = bytes.initializeMemory(as: UInt8.self, repeating: 0) }
            _ = try ready.prediction(from: MLDictionaryFeatureProvider(dictionary: ["logmel_data": silence]))
        }
        return place.path
    }
}
