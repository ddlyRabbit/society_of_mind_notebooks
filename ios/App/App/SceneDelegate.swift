import UIKit
import Capacitor
import WebKit
import GoogleSignIn

class NotebooksBridgeViewController: CAPBridgeViewController {
    private let pencil = NotebooksPencilBridge()
    private let membership=MembershipNative(bundle:"co.societyofmind.notebooks",origin:"capacitor://localhost",trusted:{ frame in
        frame.isMainFrame && frame.securityOrigin.protocol=="capacitor" && frame.securityOrigin.host=="localhost" && frame.request.url?.scheme=="capacitor" && frame.request.url?.host=="localhost"
    })
    private let workspaceDevice=NotebooksDeviceBridge()
    func deviceBackground(){workspaceDevice.background()}
    func cancelPencil() { pencil.cancel() }
    // Capacitor's default root view is the WKWebView itself, so a notch
    // can overlap its HTML controls even when WebKit reports zero CSS safe
    // insets. Constrain the actual native viewport once, never add both
    // native and CSS padding. The surrounding surface matches the web panel.
    private let safeSurfaceColor = UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 28.0/255.0, green: 30.0/255.0, blue: 38.0/255.0, alpha: 1)
            : UIColor(red: 255.0/255.0, green: 242.0/255.0, blue: 228.0/255.0, alpha: 1)
    }
    // So that menu commands find this screen when nothing on the page has the keyboard.
    override var canBecomeFirstResponder: Bool { true }
    override var preferredStatusBarStyle: UIStatusBarStyle {
        traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
    }
    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        if previousTraitCollection?.userInterfaceStyle != traitCollection.userInterfaceStyle {
            setNeedsStatusBarAppearanceUpdate()
        }
    }
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WorkspaceNative())
        bridge?.registerPluginInstance(MeetingNative())
        bridge?.registerPluginInstance(MeetingInferenceNative())
        bridge?.registerPluginInstance(AccountNative())
        bridge?.registerPluginInstance(GemmaNative())
        if let webView {
            let safeRoot = UIView(frame: .zero)
            safeRoot.backgroundColor = safeSurfaceColor
            webView.removeFromSuperview()
            view = safeRoot
            webView.translatesAutoresizingMaskIntoConstraints = false
            webView.scrollView.contentInsetAdjustmentBehavior = .never
            safeRoot.addSubview(webView)
            NSLayoutConstraint.activate([
                webView.topAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.topAnchor),
                webView.bottomAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.bottomAnchor),
                webView.leadingAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.leadingAnchor),
                webView.trailingAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.trailingAnchor)
            ])
            // Notes live in the page's own database. This asks WebKit never to clear it when the device is short of space.
            webView.configuration.userContentController.addUserScript(WKUserScript(source: "navigator.storage?.persist?.().catch(()=>{});", injectionTime: .atDocumentEnd, forMainFrameOnly: true))
            pencil.install(in: webView.configuration.userContentController)
            pencil.attach(webView: webView)
            membership.install(in: webView.configuration.userContentController)
            workspaceDevice.install(webView:webView,presenter:self)
        }
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = NotebooksBridgeViewController()
        window?.makeKeyAndVisible()
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
        for context in connectionOptions.urlContexts where context.url.isFileURL { IncomingFiles.shared.receive(context.url) }
        for context in connectionOptions.urlContexts where !isRecordingURL(context.url) && !context.url.isFileURL { _ = GIDSignIn.sharedInstance.handle(context.url) }
        if let shortcut=connectionOptions.shortcutItem{NativeQuickNoteQueue.shared.receive(shortcut)}
    }
    func windowScene(_ windowScene:UIWindowScene,performActionFor shortcutItem:UIApplicationShortcutItem,completionHandler:@escaping (Bool)->Void){
        completionHandler(NativeQuickNoteQueue.shared.receive(shortcutItem))
    }
    func sceneDidEnterBackground(_ scene:UIScene){(window?.rootViewController as? NotebooksBridgeViewController)?.deviceBackground()}
    func sceneWillResignActive(_ scene: UIScene) { (window?.rootViewController as? NotebooksBridgeViewController)?.cancelPencil() }
    private func isRecordingURL(_ url:URL)->Bool{url.scheme=="co.societyofmind.notebooks" && url.host=="recording" && url.path.isEmpty && url.query==nil && url.fragment==nil}
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        // Generic system recording-status tap only foregrounds the app; no
        // notebook or account identifier may be encoded or acted on.
        for context in URLContexts where context.url.isFileURL { IncomingFiles.shared.receive(context.url) }
        let remaining=Set(URLContexts.filter{!isRecordingURL($0.url) && !$0.url.isFileURL})
        for context in remaining { _ = GIDSignIn.sharedInstance.handle(context.url) }
        if !remaining.isEmpty{SceneDelegateProxy.shared.scene(scene, openURLContexts: remaining)}
    }
    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

