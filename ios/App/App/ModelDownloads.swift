import Foundation
import Network

/// The AI models come in pieces of 128 MB that iOS itself fetches, so a download goes on while the phone is
/// locked or another app is open, and even when this app was closed by the system. What has arrived is kept.
/// The caller checks the finished file byte for byte before it is used.
final class ModelDownloads: NSObject, URLSessionDownloadDelegate {
    enum Failure: Error { case cancelled, connection, storage }
    static let shared = ModelDownloads(), identifier = "co.societyofmind.notebooks.models"
    static let piece: Int64 = 128 << 20

    private final class Job {
        let url: URL, bytes: Int64, costly: Bool, progress: (Int64) -> Void, done: (Failure?) -> Void
        var written: [Int64: Int64] = [:], tries = 0, told: Int64 = -1
        init(url: URL, bytes: Int64, costly: Bool, progress: @escaping (Int64) -> Void, done: @escaping (Failure?) -> Void) {
            self.url = url; self.bytes = bytes; self.costly = costly; self.progress = progress; self.done = done
        }
    }
    private let queue = DispatchQueue(label: "notebooks.models")
    private var jobs: [String: Job] = [:], finishedEvents: (() -> Void)?
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.background(withIdentifier: Self.identifier)
        config.isDiscretionary = false; config.sessionSendsLaunchEvents = true; config.httpMaximumConnectionsPerHost = 4
        config.httpShouldSetCookies = false; config.httpCookieStorage = nil; config.urlCredentialStorage = nil; config.urlCache = nil
        config.timeoutIntervalForResource = 3 * 24 * 3600
        let delegates = OperationQueue(); delegates.maxConcurrentOperationCount = 1; delegates.underlyingQueue = queue
        return URLSession(configuration: config, delegate: self, delegateQueue: delegates)
    }()

    // A model is named by its place in Application Support, so pieces find it again after a restart.
    private static func root() throws -> URL { try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true) }
    private static func partial(_ path: String) throws -> URL { try root().appendingPathComponent(path + ".partial") }
    private static func pieces(_ path: String) throws -> URL { try root().appendingPathComponent(path + ".pieces", isDirectory: true) }
    private static func size(_ file: URL) -> Int64 { ((try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? NSNumber)?.int64Value ?? 0 }
    private static func kept(_ path: String) -> [(Range<Int64>, URL)] {
        guard let folder = try? pieces(path), let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return [] }
        return files.compactMap { file -> (Range<Int64>, URL)? in
            let ends = file.lastPathComponent.split(separator: "-").compactMap { Int64($0) }
            guard ends.count == 2, ends[0] >= 0, ends[0] < ends[1], size(file) == ends[1] - ends[0] else { try? FileManager.default.removeItem(at: file); return nil }
            return (ends[0]..<ends[1], file)
        }.sorted { $0.0.lowerBound < $1.0.lowerBound }
    }
    /// How much of a model is on this device already.
    static func stored(_ path: String) -> Int64 { ((try? partial(path)).map(size) ?? 0) + kept(path).reduce(0) { $0 + Int64($1.0.count) } }

    /// Called at every start of the app, also when the system starts it because pieces have arrived.
    func wake(_ finished: (() -> Void)? = nil) { queue.async { if let finished { self.finishedEvents = finished }; _ = self.session } }

    /// `path.partial` holds the whole model when `done` comes without a failure.
    func fetch(_ path: String, from url: URL, bytes: Int64, progress: @escaping (Int64) -> Void, done: @escaping (Failure?) -> Void) {
        let monitor = NWPathMonitor(); var asked = false
        monitor.pathUpdateHandler = { now in
            guard !asked else { return }
            asked = true; monitor.cancel(); let costly = now.isExpensive || now.isConstrained
            self.jobs[path]?.done(.cancelled)
            self.jobs[path] = Job(url: url, bytes: bytes, costly: costly, progress: progress, done: done)
            self.go(path)
        }
        monitor.start(queue: queue)
    }
    /// Nobody waits for it now, but the pieces go on arriving; the next `fetch` finds them.
    func leave(_ path: String) { queue.async { self.jobs.removeValue(forKey: path)?.done(.cancelled) } }
    func cancel(_ path: String) {
        queue.async {
            let job = self.jobs.removeValue(forKey: path)
            self.session.getAllTasks { tasks in for t in tasks where Self.place(t)?.0 == path { t.cancel() } }
            job?.done(.cancelled)
        }
    }

    private static func place(_ task: URLSessionTask) -> (String, Range<Int64>)? {
        let parts = (task.taskDescription ?? "").split(separator: "|").map(String.init)
        guard parts.count == 3, let from = Int64(parts[1]), let to = Int64(parts[2]), from < to else { return nil }
        return (parts[0], from..<to)
    }
    private static func allowed(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", let host = url.host?.lowercased() else { return false }
        return host == "huggingface.co" || host.hasSuffix(".huggingface.co") || host.hasSuffix(".hf.co")
    }
    /// Asks for whatever is neither here nor on its way.
    private func go(_ path: String) {
        guard let job = jobs[path] else { return }
        do { try join(path, job) } catch { finish(path, .storage); return }
        guard let file = try? Self.partial(path) else { finish(path, .storage); return }
        let have = Self.size(file); if have == job.bytes { finish(path, nil); return }
        session.getAllTasks { tasks in self.queue.async {
            guard self.jobs[path] === job else { return }
            var taken = Self.kept(path).map(\.0)
            for task in tasks where task.state == .running || task.state == .suspended { if let (other, range) = Self.place(task), other == path { taken.append(range) } }
            taken.sort { $0.lowerBound < $1.lowerBound }
            var at = Self.size(file)
            while at < job.bytes {
                if let hit = taken.first(where: { $0.contains(at) }) { at = hit.upperBound; continue }
                let next = taken.first { $0.lowerBound > at }?.lowerBound ?? job.bytes, end = min(next, job.bytes, (at / Self.piece + 1) * Self.piece)
                var request = URLRequest(url: job.url)
                request.setValue("identity", forHTTPHeaderField: "Accept-Encoding"); request.setValue("bytes=\(at)-\(end - 1)", forHTTPHeaderField: "Range")
                // Begun on Wi-Fi, it stays on Wi-Fi.
                request.allowsExpensiveNetworkAccess = job.costly; request.allowsConstrainedNetworkAccess = job.costly
                let task = self.session.downloadTask(with: request)
                task.taskDescription = "\(path)|\(at)|\(end)"; task.countOfBytesClientExpectsToReceive = end - at; task.resume()
                at = end
            }
        } }
    }
    /// Pieces that follow what is there are added to it and removed.
    private func join(_ path: String, _ job: Job) throws {
        let file = try Self.partial(path)
        if Self.size(file) > job.bytes { try FileManager.default.removeItem(at: file) }
        if !FileManager.default.fileExists(atPath: file.path) {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            guard FileManager.default.createFile(atPath: file.path, contents: nil) else { throw Failure.storage }
        }
        let output = try FileHandle(forWritingTo: file); defer { try? output.close() }
        for (range, piece) in Self.kept(path) {
            guard range.lowerBound <= Int64(try output.seekToEnd()) else { break }
            // Cut off while it was being added last time: it is added again from its start.
            try output.truncate(atOffset: UInt64(range.lowerBound)); try output.seek(toOffset: UInt64(range.lowerBound))
            let input = try FileHandle(forReadingFrom: piece); defer { try? input.close() }
            while try autoreleasepool(invoking: {
                guard let data = try input.read(upToCount: 4 << 20), !data.isEmpty else { return false }
                try output.write(contentsOf: data); return true
            }) {}
            try output.synchronize(); try FileManager.default.removeItem(at: piece)
        }
    }
    private func finish(_ path: String, _ failure: Failure?) {
        guard let job = jobs.removeValue(forKey: path) else { return }
        if failure == nil { try? FileManager.default.removeItem(at: Self.pieces(path)); job.progress(job.bytes) }
        else { session.getAllTasks { tasks in for t in tasks where Self.place(t)?.0 == path { t.cancel() } } }
        job.done(failure)
    }
    private func tell(_ path: String) {
        guard let job = jobs[path] else { return }
        let now = min(job.bytes, Self.stored(path) + job.written.values.reduce(0, +))
        if abs(now - job.told) >= 4 << 20 { job.told = now; job.progress(now) }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let (path, range) = Self.place(downloadTask), let job = jobs[path] else { return }
        job.written[range.lowerBound] = min(totalBytesWritten, Int64(range.count)); tell(path)
    }
    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let (path, range) = Self.place(downloadTask), let http = downloadTask.response as? HTTPURLResponse, Self.allowed(http.url),
              http.statusCode == 206, Self.size(location) == Int64(range.count), let folder = try? Self.pieces(path) else { return }
        // The file is gone when this returns.
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let place = folder.appendingPathComponent("\(range.lowerBound)-\(range.upperBound)")
        try? FileManager.default.removeItem(at: place); try? FileManager.default.moveItem(at: location, to: place)
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let (path, range) = Self.place(task), let job = jobs[path] else { return }
        job.written[range.lowerBound] = nil
        let here = Self.kept(path).contains { $0.0 == range }
        if here { job.tries = 0; go(path); return }
        if (error as? URLError)?.code == .cancelled, jobs[path] == nil { return }
        job.tries += 1
        if job.tries > 12 { finish(path, .connection); return }
        queue.asyncAfter(deadline: .now() + .seconds(min(30, job.tries * 2))) { [weak self] in if self?.jobs[path] === job { self?.go(path) } }
    }
    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        queue.async { let body = self.finishedEvents; self.finishedEvents = nil; DispatchQueue.main.async { body?() } }
    }
}
