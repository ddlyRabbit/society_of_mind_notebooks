import Foundation

/// iOS lets an app use the graphics chip only while it is on the screen, and closes the largest apps first when they
/// are not. So the AI stops when the person leaves, gives its memory back, and does the interrupted step again when
/// they return. Time away does not count towards any limit.
final class OnScreen: @unchecked Sendable {
    static let shared = OnScreen()
    private let state = NSCondition()
    private var seen = true, times = 0, since: TimeInterval = 0, before: TimeInterval = 0, next = 0, hooks: [Int: () -> Void] = [:]
    private init() {
        // By name: this file also goes into the old Mac build, which has no UIKit. There the app is always on the screen.
        let center = NotificationCenter.default
        center.addObserver(forName: Notification.Name("UIApplicationDidEnterBackgroundNotification"), object: nil, queue: nil) { [weak self] _ in self?.set(false) }
        for name in ["UIApplicationWillEnterForegroundNotification", "UIApplicationDidBecomeActiveNotification"] {
            center.addObserver(forName: Notification.Name(name), object: nil, queue: nil) { [weak self] _ in self?.set(true) }
        }
    }
    /// iOS can also start the app unseen, when a download has finished.
    func start(here: Bool) { set(here) }
    var here: Bool { state.lock(); defer { state.unlock() }; return seen }
    /// How often the app has left the screen. A step during which this changed is done again.
    var left: Int { state.lock(); defer { state.unlock() }; return times }
    /// Seconds spent away so far, asleep or not.
    var away: TimeInterval { state.lock(); defer { state.unlock() }; return before + (seen ? 0 : ProcessInfo.processInfo.systemUptime - since) }
    private func set(_ now: Bool) {
        state.lock()
        guard now != seen else { state.unlock(); return }
        let at = ProcessInfo.processInfo.systemUptime
        seen = now; if now { before += at - since } else { times += 1; since = at }
        let run = now ? [] : Array(hooks.values); state.broadcast(); state.unlock()
        for body in run { DispatchQueue.global(qos: .userInitiated).async(execute: body) }
    }
    func onLeaving(_ body: @escaping () -> Void) -> Int {
        state.lock(); next += 1; let id = next; hooks[id] = body; let gone = !seen; state.unlock()
        if gone { body() }
        return id
    }
    func forget(_ id: Int) { state.lock(); hooks[id] = nil; state.unlock() }
    /// Holds this thread until the app is on the screen, or `stopped` says that nobody waits for it any more.
    func wait(_ stopped: () -> Bool) {
        // `stopped` may ask this object something itself, so it is called without the lock.
        while !here && !stopped() { state.lock(); if !seen { _ = state.wait(until: Date().addingTimeInterval(0.5)) }; state.unlock() }
    }
    func wait(_ check: () throws -> Void) async throws {
        while !here { try check(); try await Task.sleep(nanoseconds: 300_000_000) }
        try check()
    }
}
