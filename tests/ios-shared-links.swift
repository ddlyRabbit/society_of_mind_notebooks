// On a Mac: swiftc -parse-as-library ios/App/App/SharedLinks.swift tests/ios-shared-links.swift -o /tmp/shared-links && /tmp/shared-links
import Foundation
@main struct SharedLinksTest {
    static func main() throws {
        let page = URL(string: "https://example.com/tides?day=1")!
        // Safari gives the link and the page's name; others put words beside it, or only words.
        precondition(SharedLinks.item(link: page, words: nil, title: " Tide \n tables ") == .init(text: "https://example.com/tides?day=1", title: "Tide tables"))
        precondition(SharedLinks.item(link: page, words: "High at noon", title: "Tides") == .init(text: "https://example.com/tides?day=1\nHigh at noon", title: "Tides"))
        precondition(SharedLinks.item(link: page, words: page.absoluteString, title: page.absoluteString) == .init(text: page.absoluteString, title: ""))
        precondition(SharedLinks.item(link: nil, words: "Look at https://example.com", title: nil) == .init(text: "Look at https://example.com", title: ""))
        precondition(SharedLinks.item(link: nil, words: nil, title: "Only this") == .init(text: "Only this", title: ""))
        precondition(SharedLinks.item(link: URL(string: "file:///etc/hosts"), words: " ", title: nil) == nil && SharedLinks.item(link: nil, words: nil, title: nil) == nil)
        precondition(SharedLinks.item(link: nil, words: String(repeating: "x", count: 30_000), title: String(repeating: "y", count: 500)).map { [$0.text.count, $0.title.count] } == [20_000, 180])
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("shared-links-" + UUID().uuidString); defer { try? FileManager.default.removeItem(at: folder) }
        precondition(!SharedLinks.waiting(in: folder) && SharedLinks.next(in: folder) == nil)
        for n in 0..<SharedLinks.most { try SharedLinks.save(.init(text: "\(n)", title: ""), in: folder); usleep(1500) }
        do { try SharedLinks.save(.init(text: "too many", title: ""), in: folder); fatalError("took more than it keeps") } catch let e as CocoaError { precondition(e.code == .fileWriteOutOfSpace) }
        try Data("{".utf8).write(to: folder.appendingPathComponent("000-broken.json"))
        for n in 0..<SharedLinks.most { precondition(SharedLinks.waiting(in: folder)); precondition(SharedLinks.next(in: folder)?.text == "\(n)", "order") }
        precondition(!SharedLinks.waiting(in: folder) && SharedLinks.next(in: folder) == nil)
        print("PASS links from the Share menu wait in order, and each comes once")
    }
}
