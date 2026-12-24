import UIKit
import WebKit
import Capacitor
import GoogleSignIn

class NotebooksBridgeViewController: CAPBridgeViewController {
    private let pencil = NotebooksPencilBridge()
    private let membership=MembershipNative(bundle:"co.societyofmind.notebooks",origin:"capacitor://localhost",trusted:{ frame in
        frame.isMainFrame && frame.securityOrigin.protocol=="capacitor" && frame.securityOrigin.host=="localhost" && frame.request.url?.scheme=="capacitor" && frame.request.url?.host=="localhost"
    })
    func cancelPencil() { pencil.cancel() }
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WorkspaceNative())
        bridge?.registerPluginInstance(HandwritingNative())
        if let webView { pencil.install(in:webView.configuration.userContentController);pencil.attach(webView:webView);membership.install(in:webView.configuration.userContentController) }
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
        for context in connectionOptions.urlContexts { _ = GIDSignIn.sharedInstance.handle(context.url) }
    }
    func sceneWillResignActive(_ scene: UIScene) { (window?.rootViewController as? NotebooksBridgeViewController)?.cancelPencil() }
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts { _ = GIDSignIn.sharedInstance.handle(context.url) }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }
    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
