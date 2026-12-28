import Foundation
import Capacitor
import CryptoKit
import LiteRTLM
import UIKit
import Network
import os

/// Gemma 4 E4B on this iPhone or iPad: meeting notes and handwriting. The model is
/// a public file, downloaded only after the person agrees, and checked byte for
/// byte. Transcripts, notes and handwriting never leave the device.
private enum Gemma {
    static let id = "gemma-4-e4b", file = "gemma-4-E4B-it.litertlm", runtime = "litert-lm-0.21.0"
    static let bytes: Int64 = 3_659_530_240
    static let hash = "0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0"
    static let url = URL(string: "https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/28299f30ee4d43294517a4ac93abd6163412f07f/" + file)!
    /// Google measured 3.4 GB in use on an iPhone 17 Pro. iPhones with 8 GB are let
    /// in, but only start the model while that much is free for this app.
    static let memory: UInt64 = 7_000_000_000, free = 3_900_000_000
    /// The same limits as the Ubuntu app: 8192 tokens in all, 1024 of them the answer.
    static let context = 8192, answer = 1024

    static var unsupported: String? { ProcessInfo.processInfo.physicalMemory < memory ? "memory" : nil }

    static func folder() throws -> URL {
        var dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("gemma-v1", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues(); values.isExcludedFromBackup = true; try dir.setResourceValues(values)
        return dir
    }
    static func model() throws -> URL { try folder().appendingPathComponent(file) }
    static func partial() throws -> URL { try folder().appendingPathComponent(file + ".partial") }
    static func receipt() throws -> URL { try folder().appendingPathComponent("verified.json") }
    static func size(_ url: URL) -> Int64 {
        // A fresh URL each time: resource values are kept with the old one.
        let v = try? URL(fileURLWithPath: url.path).resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey])
        return v?.isRegularFile == true && v?.isSymbolicLink != true ? Int64(v?.fileSize ?? 0) : 0
    }
    static func stamp() throws -> String {
        let url = try model(); guard size(url) == bytes else { throw GemmaFailure.integrity }
        let date = try URL(fileURLWithPath: url.path).resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        return [runtime, hash, String(date?.timeIntervalSince1970 ?? 0)].joined(separator: ":")
    }
    /// The receipt names the exact file, so the 3.7 GB are not read again each time.
    static func verifiedBackend() -> String? {
        guard let data = try? Data(contentsOf: receipt()), data.count < 4096,
              let row = try? JSONSerialization.jsonObject(with: data) as? [String: String],
              let mark = try? stamp(), row["stamp"] == mark, let backend = row["backend"], ["gpu", "cpu"].contains(backend) else { return nil }
        return backend
    }
    static func exact(_ url: URL, _ check: () throws -> Void) throws -> Bool {
        guard size(url) == bytes else { return false }
        let input = try FileHandle(forReadingFrom: url); defer { try? input.close() }
        var digest = SHA256()
        while try autoreleasepool(invoking: {
            guard let data = try input.read(upToCount: 1 << 20), !data.isEmpty else { return false }
            try check(); digest.update(data: data); return true
        }) {}
        return digest.finalize().map { String(format: "%02x", $0) }.joined() == hash
    }
}
private enum GemmaFailure: Error {
    case cancelled, invalid, integrity, memory, storage, connection, test, missing
    var message: String {
        switch self {
        case .memory: return "There is not enough free memory right now. Close a few apps and try again."
        case .storage: return "There is not enough free space on this device. Gemma 4 needs about 4.5 GB."
        case .connection: return "The download stopped. Check the connection and try again; it continues where it stopped."
        case .cancelled: return "Cancelled"
        case .integrity: return "The downloaded file was damaged. Try again."
        case .test: return "Gemma 4 did not pass its check on this device."
        case .missing: return "Download Gemma 4 first."
        case .invalid: return "Gemma 4 could not finish."
        }
    }
}
private final class GemmaSession: @unchecked Sendable {
    let id: String
    private let lock = NSLock(); private var stopped = false; private var hook: (() -> Void)?
    init(_ id: String) { self.id = id }
    var cancelled: Bool { lock.lock(); defer { lock.unlock() }; return stopped }
    func check() throws { if cancelled { throw GemmaFailure.cancelled } }
    func onCancel(_ body: (() -> Void)?) {
        lock.lock(); hook = body; let now = stopped; lock.unlock(); if now { body?() }
    }
    func cancel() { lock.lock(); stopped = true; let body = hook; lock.unlock(); body?() }
}

/// One engine for the whole app. It starts on the graphics processor and falls back
/// to the CPU. Being an actor, it does one thing at a time.
private actor GemmaRunner {
    private var engine: Engine?
    private(set) var backend: String?

    func open(gpu: Bool) async throws {
        if engine != nil { return }
        guard os_proc_available_memory() == 0 || os_proc_available_memory() >= Gemma.free else { throw GemmaFailure.memory }
        #if !targetEnvironment(simulator)
        if gpu { do { try await start(gpu: true); return } catch { engine = nil } }
        #endif
        try await start(gpu: false)
    }
    private func start(gpu: Bool) async throws {
        let cache = try Gemma.folder().appendingPathComponent("cache", isDirectory: true)
        try FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true)
        let kind: Backend = gpu ? .gpu : .cpu()
        let next = Engine(engineConfig: try EngineConfig(modelPath: Gemma.model().path, backend: kind, visionBackend: kind,
                                                         maxNumTokens: Gemma.context, cacheDir: cache.path))
        try await next.initialize()
        engine = next; backend = gpu ? "gpu" : "cpu"
    }
    /// The answer always follows the given expression.
    func answer(system: String, user: String, regex: String, png: Data?, session: GemmaSession) async throws -> String {
        guard let engine else { throw GemmaFailure.missing }
        try session.check()
        let config = try ConversationConfig(systemMessage: Message(system, role: .system),
                                            samplerConfig: SamplerConfig(topK: 1, topP: 1, temperature: 0, seed: 1),
                                            thinkingConfig: ThinkingConfig(enableThinking: false),
                                            automaticToolCalling: false, enableResponseFormat: true)
        let conversation = try await engine.createConversation(with: config)
        session.onCancel { try? conversation.cancel() }
        defer { session.onCancel(nil); conversation.close() }
        var parts: [Content] = []; if let png { parts.append(.imageData(png)) }; parts.append(.text(user))
        let reply = try await conversation.sendMessage(Message(contents: parts), maxOutputTokens: Gemma.answer,
                                                       thinkingConfig: ThinkingConfig(enableThinking: false),
                                                       responseFormat: .regex(pattern: regex))
        try session.check()
        return reply.contents.toString
    }
    func close() { engine = nil; backend = nil }
}

/// Continues a download that was cut off, because 3.7 GB rarely come in one go.
private final class GemmaDownload: NSObject, URLSessionDataDelegate {
    private let session: GemmaSession, progress: (Int64) -> Void
    private var output: FileHandle?, have: Int64, reported: Int64 = 0, failure: GemmaFailure?
    private var done: CheckedContinuation<Void, Error>?
    init(_ session: GemmaSession, progress: @escaping (Int64) -> Void) throws {
        self.session = session; self.progress = progress
        let file = try Gemma.partial(); if Gemma.size(file) > Gemma.bytes { try? FileManager.default.removeItem(at: file) }
        if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: nil) }
        have = Gemma.size(file)
    }
    private static func allowed(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", url.user == nil, url.password == nil, url.port == nil || url.port == 443, let host = url.host?.lowercased() else { return false }
        return host == "huggingface.co" || host.hasSuffix(".huggingface.co") || host.hasSuffix(".hf.co")
    }
    func run() async throws {
        let space = try Gemma.folder().resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage ?? 0
        guard space >= Gemma.bytes - have + 700_000_000 else { throw GemmaFailure.storage }
        if have < Gemma.bytes {
            let config = URLSessionConfiguration.ephemeral
            config.httpShouldSetCookies = false; config.httpCookieStorage = nil; config.urlCredentialStorage = nil; config.urlCache = nil
            config.timeoutIntervalForRequest = 60; config.timeoutIntervalForResource = 4 * 3600
            let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
            let web = URLSession(configuration: config, delegate: self, delegateQueue: queue)
            var request = URLRequest(url: Gemma.url); request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
            if have > 0 { request.setValue("bytes=\(have)-", forHTTPHeaderField: "Range") }
            let task = web.dataTask(with: request)
            defer { session.onCancel(nil); web.finishTasksAndInvalidate(); try? output?.close() }
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
                done = c; session.onCancel { task.cancel() }; task.resume()
            }
        }
        let file = try Gemma.partial()
        guard Gemma.size(file) == Gemma.bytes else { throw GemmaFailure.connection }
        guard try Gemma.exact(file, session.check) else { try? FileManager.default.removeItem(at: file); throw GemmaFailure.integrity }
        let target = try Gemma.model(); try session.check()
        try? FileManager.default.removeItem(at: Gemma.receipt()); try? FileManager.default.removeItem(at: target)
        try FileManager.default.moveItem(at: file, to: target); progress(Gemma.bytes)
    }
    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard Self.allowed(request.url), let url = request.url else { failure = .connection; completionHandler(nil); task.cancel(); return }
        var next = URLRequest(url: url); next.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if have > 0 { next.setValue("bytes=\(have)-", forHTTPHeaderField: "Range") }
        completionHandler(next)
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        do {
            guard let http = response as? HTTPURLResponse, Self.allowed(http.url), http.statusCode == 200 || http.statusCode == 206 else { throw GemmaFailure.connection }
            if http.statusCode == 200 { have = 0 }
            guard http.expectedContentLength < 0 || http.expectedContentLength == Gemma.bytes - have else { throw GemmaFailure.connection }
            let handle = try FileHandle(forWritingTo: Gemma.partial()); try handle.truncate(atOffset: UInt64(have)); try handle.seek(toOffset: UInt64(have))
            output = handle; reported = have; completionHandler(.allow)
        } catch { failure = .connection; completionHandler(.cancel) }
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard !session.cancelled, have + Int64(data.count) <= Gemma.bytes else { failure = session.cancelled ? .cancelled : .integrity; dataTask.cancel(); return }
        do { try output?.write(contentsOf: data) } catch { failure = .storage; dataTask.cancel(); return }
        have += Int64(data.count)
        if have - reported >= 8 << 20 { reported = have; progress(have) }
    }
    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let c = done; done = nil
        if session.cancelled { c?.resume(throwing: GemmaFailure.cancelled) }
        else if let failure { c?.resume(throwing: failure) }
        else if error != nil { c?.resume(throwing: GemmaFailure.connection) }
        else { c?.resume() }
    }
}

@objc(GemmaNative)
public final class GemmaNative: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GemmaNative", jsName = "GemmaNative"
    public let pluginMethods: [CAPPluginMethod] = ["probe", "status", "install", "generate", "close", "keepAwake", "network", "remove"].map { .init(name: $0, returnType: CAPPluginReturnPromise) }
    private let runner = GemmaRunner(), lock = NSLock()
    private var sessions: [String: GemmaSession] = [:], work = 0, lastWork = Date.distantPast, tail: Task<Void, Never>?, memoryWatch: NSObjectProtocol?

    public override func load() {
        memoryWatch = NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: nil) { [weak self] _ in self?.idle(after: 0) }
        // Earlier test builds kept another notes model; its 1.4 GB are not needed now.
        if let old = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: false).appendingPathComponent("local-meeting-models-v1") {
            for name in ["Qwen_Qwen3.5-2B-Q4_K_M.gguf", "qwen2b-verified-runtime-v1.json"] { try? FileManager.default.removeItem(at: old.appendingPathComponent(name)) }
        }
    }
    deinit { if let memoryWatch { NotificationCenter.default.removeObserver(memoryWatch) } }

    private func row(_ backend: String?) -> [String: Any] {
        var r: [String: Any] = ["modelId": Gemma.id, "bytes": Gemma.bytes, "runtime": Gemma.runtime, "installed": backend != nil, "verified": backend != nil]
        if let backend { r["backend"] = backend }; return r
    }
    /// Requests run one after another, in the order they came.
    private func submit(_ call: CAPPluginCall, _ body: @escaping (GemmaSession) async throws -> [String: Any]) {
        if Gemma.unsupported != nil { call.reject("Gemma 4 is not available on this device (memory)"); return }
        guard let id = call.getString("session"), id.range(of: "^[A-Za-z0-9_-]{16,80}$", options: .regularExpression) != nil, call.getString("modelId") == Gemma.id else { call.reject("Invalid request"); return }
        lock.lock()
        let session = sessions[id] ?? GemmaSession(id); sessions[id] = session; work += 1; let before = tail
        tail = Task.detached(priority: .userInitiated) { [weak self] in
            await before?.value
            do { try session.check(); let result = try await body(session); try session.check(); call.resolve(result) }
            catch { call.reject(session.cancelled ? "Cancelled" : (error as? GemmaFailure ?? .invalid).message) }
            self?.finished()
        }
        lock.unlock()
    }
    private func finished() { lock.lock(); work -= 1; lastWork = Date(); lock.unlock(); idle(after: 5) }
    /// In memory only while it works: with nothing asked for a few seconds it goes, whoever may ask again.
    private func idle(after seconds: UInt64) {
        Task { [weak self] in
            if seconds > 0 { try? await Task.sleep(nanoseconds: seconds * 1_000_000_000) }
            guard let self else { return }
            if self.isIdle(for: Double(seconds)) { await self.runner.close() }
        }
    }
    private func isIdle(for seconds: Double) -> Bool { lock.lock(); defer { lock.unlock() }; return work == 0 && Date().timeIntervalSince(lastWork) >= seconds - 0.2 }

    /// The screen stays on while the page asks for it, and only while this app is in front.
    @objc public func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") == true
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on; call.resolve() }
    }
    /// Whether this connection may cost the person money. Large downloads wait for one that does not.
    @objc public func network(_ call: CAPPluginCall) {
        let monitor = NWPathMonitor(), once = NSLock(); var answered = false
        monitor.pathUpdateHandler = { path in
            once.lock(); let first = !answered; answered = true; once.unlock(); guard first else { return }
            monitor.cancel(); call.resolve(["online": path.status == .satisfied, "metered": path.isExpensive || path.isConstrained])
        }
        monitor.start(queue: .global(qos: .utility))
    }
    /// Local AI was turned off on this device: stop what is running and delete the model.
    @objc public func remove(_ call: CAPPluginCall) {
        lock.lock()
        let stopping = Array(sessions.values); sessions.removeAll(); work += 1; let before = tail
        tail = Task.detached(priority: .userInitiated) { [weak self] in
            await before?.value; await self?.runner.close()
            let had = Self.stored(); if let folder = try? Gemma.folder() { try? FileManager.default.removeItem(at: folder) }
            let left = Self.stored(); self?.finished(); call.resolve(["freed": had - left, "left": left])
        }
        lock.unlock(); stopping.forEach { $0.cancel() }
    }
    private static func stored() -> Int64 {
        guard let folder = try? Gemma.folder(), let files = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: nil) else { return 0 }
        return files.compactMap { $0 as? URL }.reduce(0) { $0 + Gemma.size($1) }
    }
    @objc public func probe(_ call: CAPPluginCall) {
        var r: [String: Any] = ["modelId": Gemma.id, "bytes": Gemma.bytes, "available": Gemma.unsupported == nil]
        if let reason = Gemma.unsupported { r["reason"] = reason }; call.resolve(r)
    }
    @objc public func status(_ call: CAPPluginCall) { submit(call) { _ in self.row(Gemma.verifiedBackend()) } }
    @objc public func close(_ call: CAPPluginCall) {
        if let id = call.getString("session") { lock.lock(); let s = sessions.removeValue(forKey: id); lock.unlock(); s?.cancel() }
        idle(after: 5); call.resolve()
    }
    @objc public func install(_ call: CAPPluginCall) {
        guard call.getBool("confirmed") == true else { call.reject("Confirm the download first"); return }
        submit(call) { session in
            if let known = Gemma.verifiedBackend() { return self.row(known) }
            if try !Gemma.exact(Gemma.model(), session.check) {
                try await GemmaDownload(session) { loaded in self.notifyListeners("modelProgress", data: ["session": session.id, "loaded": loaded, "total": Gemma.bytes]) }.run()
            }
            return self.row(try await self.selfTest(session))
        }
    }
    @objc public func generate(_ call: CAPPluginCall) {
        guard let system = call.getString("system"), let user = call.getString("user"), let regex = call.getString("regex"),
              !system.isEmpty, system.utf8.count <= 8000, !user.isEmpty, user.utf8.count <= 16000, !regex.isEmpty, regex.utf8.count <= 24000 else { call.reject("Invalid request"); return }
        var png: Data?
        if let picture = call.getString("png") {
            guard picture.utf8.count <= 4 << 20, let data = Data(base64Encoded: picture), data.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]) else { call.reject("Invalid request"); return }
            png = data
        }
        submit(call) { session in
            guard let known = Gemma.verifiedBackend() else { throw GemmaFailure.missing }
            try await self.runner.open(gpu: known == "gpu"); let start = Date()
            let text = try await self.runner.answer(system: system, user: user, regex: regex, png: png, session: session)
            var r = self.row(await self.runner.backend); r["text"] = text; r["ms"] = Int(Date().timeIntervalSince(start) * 1000); return r
        }
    }
    /// The model counts as ready only after it has done both jobs correctly here.
    private func selfTest(_ session: GemmaSession) async throws -> String {
        for gpu in [true, false] {
            await runner.close(); try session.check()
            do {
                try await runner.open(gpu: gpu)
                let task = try await runner.answer(system: "Answer with one word.", user: "\"Aman will test the tablet by Friday.\"\n\nIn meeting notes, is this a FACT, a TASK still to be done, or an OPEN question?", regex: "FACT|TASK|OPEN", png: nil, session: session)
                let read = try await runner.answer(system: "You copy handwriting into text. Write exactly the words in the picture, on one line.", user: "Copy the handwriting.", regex: "[^\\x00-\\x1f<>{}\\[\\]\\\\]{1,160}", png: Self.sample(), session: session)
                guard task.trimmingCharacters(in: .whitespacesAndNewlines) == "TASK", read.lowercased().contains("green"), let backend = await runner.backend else { throw GemmaFailure.test }
                try JSONSerialization.data(withJSONObject: ["stamp": Gemma.stamp(), "backend": backend], options: .sortedKeys).write(to: Gemma.receipt(), options: .atomic)
                return backend
            } catch {
                // A graphics driver that gives wrong or no answers gets one more try on the CPU.
                if session.cancelled || !gpu { throw error }
                if let failure = error as? GemmaFailure, case .memory = failure { throw failure }
            }
        }
        throw GemmaFailure.test
    }
    private static func sample() -> Data {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: 900, height: 200), format: format).pngData { context in
            UIColor.white.setFill(); context.fill(CGRect(x: 0, y: 0, width: 900, height: 200))
            let font = UIFont(name: "BradleyHandITCTT-Bold", size: 88) ?? UIFont.italicSystemFont(ofSize: 88)
            ("three green boats" as NSString).draw(at: CGPoint(x: 60, y: 45), withAttributes: [.font: font, .foregroundColor: UIColor(white: 0.07, alpha: 1)])
        }
    }
}
