import UIKit
import UniformTypeIdentifiers

/// "Notebooks" in the Share menu of Safari and other apps. It keeps the link for the app, says so, and goes away by itself.
final class ShareViewController: UIViewController {
    private let mark = UIImageView(), line = UILabel(), more = UILabel(), done = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        preferredContentSize = CGSize(width: 340, height: 240)
        mark.contentMode = .scaleAspectFit
        mark.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 44, weight: .regular)
        line.font = .preferredFont(forTextStyle: .headline)
        more.font = .preferredFont(forTextStyle: .subheadline)
        more.textColor = .secondaryLabel
        for label in [line, more] { label.numberOfLines = 0; label.textAlignment = .center; label.adjustsFontForContentSizeCategory = true }
        done.setTitle("Done", for: .normal)
        done.titleLabel?.font = .preferredFont(forTextStyle: .body)
        done.addTarget(self, action: #selector(close), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [mark, line, more, done])
        stack.axis = .vertical; stack.alignment = .center; stack.spacing = 10
        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.isHidden = true
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor), stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            stack.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -48)])
        read { [weak self] item in
            var kept = false, full = false
            if let item { do { try SharedLinks.save(item); kept = true } catch { full = (error as? CocoaError)?.code == .fileWriteOutOfSpace } }
            stack.isHidden = false
            self?.say(kept: kept, full: full)
        }
    }
    private func say(kept: Bool, full: Bool) {
        mark.image = UIImage(systemName: kept ? "checkmark.circle.fill" : "exclamationmark.circle")
        mark.tintColor = kept ? .systemGreen : .secondaryLabel
        line.text = kept ? "Saved for Notebooks" : full ? "Too many links are waiting" : "Notebooks can't take this"
        more.text = kept ? "Open Notebooks to put it in a notebook." : full ? "Open Notebooks first, then share this again." : "It takes links and text."
        UIAccessibility.post(notification: .screenChanged, argument: line)
        guard kept else { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        // Whoever has the screen read out closes it with Done.
        if !UIAccessibility.isVoiceOverRunning { DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { [weak self] in self?.close() } }
    }
    @objc private func close() { extensionContext?.completeRequest(returningItems: nil) }

    /// What apps hand over differs: a link, words, or words with the link in them. The page's name comes beside it.
    private func read(_ then: @escaping (SharedLinks.Item?) -> Void) {
        let items = (extensionContext?.inputItems ?? []).compactMap { $0 as? NSExtensionItem }, group = DispatchGroup(), lock = NSLock()
        var link: URL?, words: String?
        for provider in items.flatMap({ $0.attachments ?? [] }) {
            if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier), !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                group.enter()
                _ = provider.loadObject(ofClass: URL.self) { found, _ in lock.lock(); link = link ?? found; lock.unlock(); group.leave() }
            } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                group.enter()
                _ = provider.loadObject(ofClass: String.self) { found, _ in lock.lock(); words = words ?? found; lock.unlock(); group.leave() }
            }
        }
        let title = items.compactMap { $0.attributedTitle?.string ?? $0.attributedContentText?.string }.first
        group.notify(queue: .main) { then(SharedLinks.item(link: link, words: words, title: title)) }
    }
}
