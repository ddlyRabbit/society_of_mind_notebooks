import XCTest

/// Presses what a person presses: Share in Safari, then Notebooks. tests/ios-journey.cjs opens the page before this and looks
/// into the app afterwards. Pictures go to /tmp/shots, or where SHOTS says.
final class Share: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private func picture(_ name: String) {
        let folder = ProcessInfo.processInfo.environment["SHOTS"] ?? "/tmp/shots"
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: folder + "/" + name + ".png"))
    }
    private func named(_ names: [String]) -> XCUIElementQuery {
        safari.descendants(matching: .any).matching(NSPredicate(format: "identifier IN %@ OR label IN %@", names, names))
    }
    private func press(_ names: [String], within seconds: TimeInterval) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        repeat {
            if let found = named(names).allElementsBoundByIndex.first(where: { $0.exists && $0.identifier != "StopButton" && $0.isHittable }) { found.tap(); return true }
            usleep(300_000)
        } while Date() < end
        return false
    }
    func testNotebooksInTheShareMenu() throws {
        continueAfterFailure = false
        safari.activate()
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30))
        // Newer versions keep Share behind the button with the three dots on a phone. A first start may show a welcome.
        // While a page loads, Safari's own stop button is called Close too.
        for _ in 0..<40 where safari.buttons["StopButton"].exists { usleep(500_000) }
        _ = press(["Continue", "Not Now", "Close"], within: 2)
        if !press(["ShareButton", "Share", "Share…"], within: 6) {
            if !(press(["MoreMenuButton", "MoreButton", "More", "PageFormatMenuButton"], within: 6) && press(["ShareButton", "Share", "Share…"], within: 8)) {
                picture("share-missing"); print(safari.debugDescription); XCTFail("No Share in Safari")
            }
        }
        sleep(3); picture("share-menu")
        let app = ["SoM Notebooks"]
        if !press(app, within: 3) {
            // The row of apps goes on to the right, and ends in More.
            let row = named(["Messages", "Mail", "Reminders", "Journal", "Notes", "News"]).allElementsBoundByIndex.first { $0.exists && $0.isHittable }
            for _ in 0..<5 where !named(app).allElementsBoundByIndex.contains(where: { $0.isHittable }) {
                guard let row else { break }
                let y = row.frame.midY, all = safari.windows.firstMatch.frame, at = { (x: CGFloat) in self.safari.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
                at(max(row.frame.maxX, all.midX)).press(forDuration: 0.05, thenDragTo: at(max(row.frame.minX - 160, 10)))
                usleep(700_000)
            }
            if !press(app, within: 2) {
                picture("share-end-of-row")
                if !(press(["More"], within: 3) && press(app, within: 6)) { picture("share-no-app"); print(safari.debugDescription); XCTFail("Notebooks is not in the Share menu") }
            }
        }
        XCTAssertTrue(named(["Saved for Notebooks"]).firstMatch.waitForExistence(timeout: 15), safari.debugDescription)
        picture("share-saved")
        // It goes away by itself.
        XCTAssertTrue(named(["Saved for Notebooks"]).firstMatch.waitForNonExistence(timeout: 12))
        XCTAssertEqual(safari.state, .runningForeground)
    }
}
