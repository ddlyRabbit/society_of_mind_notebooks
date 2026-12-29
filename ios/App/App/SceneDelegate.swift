import UIKit
import Capacitor
import WebKit
import GoogleSignIn

/// The page sits between the status bar and the home indicator. These strips
/// take the page's own colour where they touch it, so no band shows around it.
private final class PageEdges: NSObject, WKScriptMessageHandler {
    let top = UIView(), bottom = UIView()
    private(set) var darkTop: Bool?
    private let changed: () -> Void
    init(changed: @escaping () -> Void) { self.changed = changed }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "capacitor", message.frameInfo.securityOrigin.host == "localhost",
              let values = message.body as? [Double], values.count == 6, values.allSatisfy({ $0 >= 0 && $0 <= 255 }) else { return }
        func colour(_ at: Int) -> UIColor { UIColor(red: values[at] / 255, green: values[at + 1] / 255, blue: values[at + 2] / 255, alpha: 1) }
        top.backgroundColor = colour(0)
        bottom.backgroundColor = colour(3)
        darkTop = values[0] * 0.299 + values[1] * 0.587 + values[2] * 0.114 < 128
        changed()
    }
    static let script = """
    (()=>{
     const port=window.webkit?.messageHandlers?.notebooksEdges;if(!port)return;
     const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ink=canvas.getContext('2d',{willReadFrequently:true});
     const sample=y=>{
      const x=innerWidth/2,layers=[];
      for(const node of document.elementsFromPoint(x,y)){
       const box=node.getBoundingClientRect(),outside=node.localName==='dialog'&&(y<box.top||y>box.bottom||x<box.left||x>box.right);
       layers.push(getComputedStyle(node,outside?'::backdrop':null).backgroundColor);
      }
      ink.fillStyle='#fff';ink.fillRect(0,0,1,1);
      for(const colour of layers.reverse()){ink.fillStyle='#0000';ink.fillStyle=colour;ink.fillRect(0,0,1,1);}
      return [...ink.getImageData(0,0,1,1).data].slice(0,3);
     };
     let last='',waiting=0;
     const look=()=>{waiting=0;const now=[...sample(1),...sample(innerHeight-2)];if(now.join()!==last){last=now.join();port.postMessage(now);}};
     const soon=()=>{if(!waiting)waiting=requestAnimationFrame(look);};
     const settle=()=>{soon();setTimeout(soon,120);setTimeout(soon,450);};
     for(const name of ['click','keyup','transitionend','animationend','close','scrollend'])document.addEventListener(name,settle,true);
     addEventListener('resize',settle);document.addEventListener('visibilitychange',settle);
     matchMedia('(prefers-color-scheme: dark)').addEventListener('change',settle);
     new MutationObserver(soon).observe(document.body,{childList:true,attributes:true});
     new MutationObserver(soon).observe(document.documentElement,{attributes:true});
     settle();setTimeout(soon,1500);
    })();
    """
}

/// The small tap under the finger when something is picked up. Web pages have it on Android and not on an iPhone.
private final class PageTouch: NSObject, WKScriptMessageHandler {
    private let generator = UIImpactFeedbackGenerator(style: .medium)
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "capacitor", message.frameInfo.securityOrigin.host == "localhost" else { return }
        generator.impactOccurred(); generator.prepare()
    }
    static let script = "if(!navigator.vibrate)navigator.vibrate=()=>{window.webkit.messageHandlers.notebooksTouch.postMessage(1);return true;};"
}

class NotebooksBridgeViewController: CAPBridgeViewController {
    private lazy var edges = PageEdges { [weak self] in self?.setNeedsStatusBarAppearanceUpdate() }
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
        edges.darkTop ?? (traitCollection.userInterfaceStyle == .dark) ? .lightContent : .darkContent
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
            for edge in [edges.top, edges.bottom] {
                edge.translatesAutoresizingMaskIntoConstraints = false
                safeRoot.addSubview(edge)
                edge.leadingAnchor.constraint(equalTo: safeRoot.leadingAnchor).isActive = true
                edge.trailingAnchor.constraint(equalTo: safeRoot.trailingAnchor).isActive = true
            }
            NSLayoutConstraint.activate([
                edges.top.topAnchor.constraint(equalTo: safeRoot.topAnchor),
                edges.top.bottomAnchor.constraint(equalTo: webView.topAnchor),
                edges.bottom.topAnchor.constraint(equalTo: webView.bottomAnchor),
                edges.bottom.bottomAnchor.constraint(equalTo: safeRoot.bottomAnchor),
                webView.topAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.topAnchor),
                webView.bottomAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.bottomAnchor),
                webView.leadingAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.leadingAnchor),
                webView.trailingAnchor.constraint(equalTo: safeRoot.safeAreaLayoutGuide.trailingAnchor)
            ])
            // Notes live in the page's own database. This asks WebKit never to clear it when the device is short of space.
            webView.configuration.userContentController.addUserScript(WKUserScript(source: "navigator.storage?.persist?.().catch(()=>{});", injectionTime: .atDocumentEnd, forMainFrameOnly: true))
            webView.configuration.userContentController.add(PageTouch(), name: "notebooksTouch")
            webView.configuration.userContentController.addUserScript(WKUserScript(source: PageTouch.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            webView.configuration.userContentController.add(edges, name: "notebooksEdges")
            webView.configuration.userContentController.addUserScript(WKUserScript(source: PageEdges.script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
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

