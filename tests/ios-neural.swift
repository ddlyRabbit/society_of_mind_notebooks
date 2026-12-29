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
        let model = CommandLine.arguments[1]
        let sounds = try CommandLine.arguments.dropFirst(2).map { path -> (String, [Float]) in
            let pcm = try Data(contentsOf: URL(fileURLWithPath: path))
            var sound = stride(from: 0, to: min(pcm.count, 959_999), by: 2).map { Float(Int16(bitPattern: UInt16(pcm[$0]) | UInt16(pcm[$0 + 1]) << 8)) / 32768 }; sound += [Float](repeating: 0, count: 480000 - sound.count)
            return (URL(fileURLWithPath: path).lastPathComponent, sound)
        }
        som_neural_use(nil); let plain = sounds.map { words(model, $0.1) }; precondition(!som_neural_loaded())
        let from = Date(), made = try NeuralSpeech.make(from: URL(fileURLWithPath: model)); print("made in", Date().timeIntervalSince(from), "s")
        som_neural_use(made); let neural = sounds.map { words(model, $0.1) }
        guard som_neural_loaded(), !som_neural_failed(), plain[0].0.contains("country") else { print("FAIL it was not used"); exit(1) }
        var far = 0, letters = 0
        for (i, sound) in sounds.enumerated() {
            let one = Array(same(plain[i].0)), two = Array(same(neural[i].0)), apart = one.difference(from: two).count
            print(sound.0, "| without:", plain[i], "| with:", neural[i], "| letters apart:", apart, "of", one.count); far += apart; letters += one.count
            if i == 0, apart > 0 { print("FAIL other words"); exit(1) }
        }
        guard far * 100 <= letters else { print("FAIL more than 1 letter in 100 is another"); exit(1) }
        print("PASS the same words with the encoder that is made on the device")
    }
}
