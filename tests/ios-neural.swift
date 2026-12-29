// See ios-neural.sh. Real speech, the real model: with the encoder that ios/neural makes and without it, the words are the same.
import Foundation
import whisper

@available(macOS 14.0, *)
@main struct NeuralTest {
    static func words(_ model: String, _ sound: [Float]) -> (String, Double) {
        var params = whisper_context_default_params(); params.use_gpu = false
        guard let context = whisper_init_from_file_with_params(model, params) else { fatalError("no context") }
        defer { whisper_free(context) }
        var full = whisper_full_default_params(WHISPER_SAMPLING_GREEDY); full.n_threads = 3; full.print_progress = false; full.temperature_inc = 0; full.audio_ctx = 1500
        let from = Date(), code = "auto".withCString { language -> Int32 in full.language = language; return sound.withUnsafeBufferPointer { whisper_full(context, full, $0.baseAddress, Int32($0.count)) } }
        precondition(code == 0)
        return ((0..<whisper_full_n_segments(context)).map { String(cString: whisper_full_get_segment_text(context, $0)) }.joined(), Date().timeIntervalSince(from))
    }
    /// As the app compares them: a comma more or less is no other word.
    static func same(_ words: String) -> String { words.lowercased().filter { $0.isLetter || $0.isNumber } }
    static func main() throws {
        setbuf(stdout, nil)
        let model = CommandLine.arguments[1], pcm = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
        var sound = stride(from: 0, to: pcm.count, by: 2).map { Float(Int16(bitPattern: UInt16(pcm[$0]) | UInt16(pcm[$0 + 1]) << 8)) / 32768 }; sound += [Float](repeating: 0, count: 480000 - sound.count)
        som_neural_use(nil); let plain = words(model, sound); precondition(!som_neural_loaded())
        let from = Date(), made = try NeuralSpeech.make(from: URL(fileURLWithPath: model)); print("made in", Date().timeIntervalSince(from), "s")
        som_neural_use(made); let neural = words(model, sound)
        print("without:", plain, "\nwith:   ", neural, "\nloaded", som_neural_loaded(), "failed", som_neural_failed())
        guard som_neural_loaded(), !som_neural_failed(), plain.0.contains("country"), same(plain.0) == same(neural.0) else { print("FAIL other words"); exit(1) }
        print("PASS the same words with the encoder that is made on the device")
    }
}
