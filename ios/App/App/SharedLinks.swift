import Foundation

/// Links and words that another app, such as Safari, shares to Notebooks. The Share menu's part of this app writes them
/// into a folder that only the two of them can open, and the app takes them out when it is next on the screen.
/// iOS gives the Share menu's part no way to open the app itself.
enum SharedLinks {
    struct Item: Codable, Equatable { let text: String; let title: String }
    /// The Share menu's part has the app's own ID with ".share" behind it.
    static let group = "group." + (Bundle.main.bundleIdentifier ?? "").replacingOccurrences(of: "\\.share$", with: "", options: .regularExpression)
    static let most = 50
    static var folder: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("shared-links", isDirectory: true) }

    /// The link comes first: the page looks for it there, and what is left becomes the excerpt.
    static func item(link: URL?, words: String?, title: String?) -> Item? {
        let clean = { (s: String?) in (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        let address = link.flatMap { ["https", "http"].contains($0.scheme?.lowercased() ?? "") ? $0.absoluteString : nil } ?? ""
        var name = clean(title), said = clean(words)
        if said == address || said == name { said = "" }
        // Without a link the words are all there is; a title that is no more than the link says nothing.
        if address.isEmpty && said.isEmpty { said = name; name = "" }
        if name == address { name = "" }
        let text = [address, said].filter { !$0.isEmpty }.joined(separator: "\n")
        return text.isEmpty || address.count > 4096 ? nil : Item(text: String(text.prefix(20_000)), title: String(name.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).prefix(180)))
    }
    private static func files(_ folder: URL) -> [URL] {
        ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "json" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }
    static func save(_ item: Item, in folder: URL? = folder) throws {
        guard let folder else { throw CocoaError(.fileNoSuchFile) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        guard files(folder).count < most else { throw CocoaError(.fileWriteOutOfSpace) }
        let name = String(format: "%015.0f-", Date().timeIntervalSince1970 * 1000) + UUID().uuidString + ".json"
        try JSONEncoder().encode(item).write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(group as CFString), nil, nil, true)
    }
    static func waiting(in folder: URL? = folder) -> Bool { folder.map { !files($0).isEmpty } ?? false }
    /// The oldest one, which leaves the folder.
    static func next(in folder: URL? = folder) -> Item? {
        guard let folder else { return nil }
        for file in files(folder) {
            let item = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Item.self, from: $0) }
            try? FileManager.default.removeItem(at: file)
            if let item, !item.text.isEmpty { return item }
        }
        return nil
    }
    /// On an iPad both can be on the screen at once, so the app hears about a new one there and then.
    static func listen() {
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
            NotificationCenter.default.post(name: SharedLinks.arrived, object: nil)
        }, group as CFString, nil, .deliverImmediately)
    }
    static let arrived = Notification.Name("notebooks.shared-link")
}
