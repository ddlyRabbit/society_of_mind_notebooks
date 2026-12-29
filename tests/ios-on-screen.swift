// On a Mac: swiftc -parse-as-library ios/App/App/OnScreen.swift tests/ios-on-screen.swift -o /tmp/on-screen && /tmp/on-screen
import Foundation
@main struct OnScreenTest {
    static func say(_ name: String) { NotificationCenter.default.post(name: Notification.Name(name), object: nil) }
    static func hold(_ stopped: () -> Bool) { OnScreen.shared.wait(stopped) } // the kind that holds its thread
    static func main() async throws {
        let screen = OnScreen.shared, start = ProcessInfo.processInfo.systemUptime
        precondition(screen.here && screen.left == 0 && screen.away == 0)
        hold { fatalError("nothing to wait for") }
        var left = 0; let hook = screen.onLeaving { left += 1 }
        say("UIApplicationDidEnterBackgroundNotification"); say("UIApplicationDidEnterBackgroundNotification")
        precondition(!screen.here && screen.left == 1)
        // Asking the object itself while waiting, as the time limit does, must not lock up.
        let asked = Date(); hold { screen.away > 0.6 }; precondition(Date().timeIntervalSince(asked) < 3)
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.4) { say("UIApplicationWillEnterForegroundNotification"); say("UIApplicationDidBecomeActiveNotification") }
        try await screen.wait { }
        precondition(screen.here && screen.left == 1 && left == 1)
        let away = screen.away; precondition(away > 0.9 && away < ProcessInfo.processInfo.systemUptime - start + 0.01, "\(away)")
        try await Task.sleep(nanoseconds: 300_000_000); precondition(screen.away == away, "time on the screen was counted")
        screen.forget(hook); say("UIApplicationDidEnterBackgroundNotification"); try await Task.sleep(nanoseconds: 200_000_000); precondition(left == 1 && screen.left == 2)
        do { try await screen.wait { throw CancellationError() }; fatalError("went on") } catch is CancellationError {}
        print("PASS waits while the app is away, and that time is known")
    }
}
