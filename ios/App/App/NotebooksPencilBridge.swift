import UIKit
import UIKit.UIGestureRecognizerSubclass
import WebKit

struct PencilRegion: Codable, Equatable {
    let id: String
    let epoch: Int
    let left: Double, top: Double, width: Double, height: Double
    let clipLeft: Double, clipTop: Double, clipWidth: Double, clipHeight: Double
    var isValid: Bool {
        let values = [left, top, width, height, clipLeft, clipTop, clipWidth, clipHeight]
        return id.range(of:#"^[A-Za-z0-9_-]{1,80}$"#,options:.regularExpression) != nil &&
            epoch > 0 && values.allSatisfy { $0.isFinite && abs($0) <= 1_000_000 } &&
            width > 0 && height > 0 && clipWidth > 0 && clipHeight > 0 &&
            clipLeft >= left-1 && clipTop >= top-1 &&
            clipLeft+clipWidth <= left+width+1 && clipTop+clipHeight <= top+height+1
    }
    func contains(_ point: CGPoint) -> Bool {
        CGRect(x:clipLeft,y:clipTop,width:clipWidth,height:clipHeight).contains(point)
    }
    func normalized(_ point: CGPoint) -> CGPoint {
        CGPoint(x:max(0,min(1,(point.x-left)/width)),y:max(0,min(1,(point.y-top)/height)))
    }
}
struct PencilRegionUpdate: Codable {
    let kind: String
    let session: String
    let generation: Int
    let width: Double
    let height: Double
    let regions: [PencilRegion]
    var isValid: Bool {
        kind == "regions" && session.range(of:#"^[A-Za-z0-9_-]{1,100}$"#,options:.regularExpression) != nil && generation > 0 && width.isFinite && height.isFinite &&
        (1...10000).contains(width) && (1...10000).contains(height) &&
        regions.count <= 64 && Set(regions.map(\.id)).count == regions.count && regions.allSatisfy(\.isValid)
    }
}

@MainActor
final class NotebooksPencilBridge: NSObject, WKScriptMessageHandlerWithReply, UIGestureRecognizerDelegate, UIPencilInteractionDelegate {
    private weak var webView: WKWebView?
    private var capture: NativePencilCapture?
    private var generation = 0, session = ""
    private var seenSessions = Set<String>()
    private var pendingBatches: [[String:Any]] = []
    private var draining = false
    private func trusted(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "capacitor" && url.host == "localhost" && url.port == nil && url.user == nil && url.password == nil && (url.path == "/" || url.path == "" || url.path == "/index.html")
    }
    func install(in content: WKUserContentController) {
        content.addScriptMessageHandler(self, contentWorld:.page, name:"learnPencil")
        if let url=Bundle.main.url(forResource:"native-pencil-host",withExtension:"js",subdirectory:"public"),
           let source=try? String(contentsOf:url,encoding:.utf8) {
            content.addUserScript(WKUserScript(source:source,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
    }
    func attach(webView: WKWebView) {
        self.webView=webView
        let recognizer=NativePencilCapture(target:nil,action:nil)
        recognizer.delegate=self
        recognizer.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.pencil.rawValue)]
        recognizer.cancelsTouchesInView=true
        recognizer.delaysTouchesBegan=false
        recognizer.delaysTouchesEnded=false
        recognizer.output={ [weak self] batch in self?.emit(batch) }
        webView.addGestureRecognizer(recognizer)
        capture=recognizer
        let interaction=UIPencilInteraction()
        interaction.delegate=self
        webView.addInteraction(interaction)
    }
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name=="learnPencil", message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url),
              let webView, trusted(webView.url),
              let data=try? JSONSerialization.data(withJSONObject:message.body),data.count<128_000,
              let update=try? JSONDecoder().decode(PencilRegionUpdate.self,from:data),update.isValid,
              ((update.session != session && !seenSessions.contains(update.session)) || (update.session == session && update.generation>generation)) else { replyHandler(nil,"Native Pencil registration rejected"); return }
        if session != update.session { capture?.cancelActive(); pendingBatches.removeAll(); generation=0;session=update.session;seenSessions.insert(session) }
        generation=update.generation
        capture?.setRegions(update.regions,viewport:CGSize(width:update.width,height:update.height))
        replyHandler(["ok":true,"generation":generation],nil)
    }
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool { true }
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        touch.type == .pencil && trusted(webView?.url)
    }
    // Respect the hardware/System Settings action. Unsupported actions, a
    // cancelled squeeze, or no exact active editor region are deliberately inert.
    static func actionName(_ preferred: UIPencilPreferredAction) -> String? {
        if preferred == .switchEraser { return "switchEraser" }
        if preferred == .switchPrevious { return "switchPrevious" }
        if preferred == .showColorPalette { return "showColorPalette" }
        if #available(iOS 17.5, *) {
            if preferred == .showInkAttributes { return "showInkAttributes" }
            if preferred == .showContextualPalette { return "showContextualPalette" }
        }
        return nil
    }
    private func perform(_ preferred: UIPencilPreferredAction, hover: CGPoint? = nil) {
        guard let action=Self.actionName(preferred),let region=capture?.actionRegion(hover: hover) else { return }
        emit(["phase":"action","action":action,"regionId":region.id,"epoch":region.epoch])
    }
    func pencilInteractionDidTap(_ interaction: UIPencilInteraction) {
        // Modern OS dispatches the richer callback; never handle both.
        if #available(iOS 17.5, *) { return }
        perform(UIPencilInteraction.preferredTapAction)
    }
    @available(iOS 17.5, *)
    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap) {
        perform(UIPencilInteraction.preferredTapAction,hover:tap.hoverPose?.location)
    }
    @available(iOS 17.5, *)
    func pencilInteraction(_ interaction: UIPencilInteraction, didReceiveSqueeze squeeze: UIPencilInteraction.Squeeze) {
        guard squeeze.phase == .ended else { return }
        perform(UIPencilInteraction.preferredSqueezeAction,hover:squeeze.hoverPose?.location)
    }
    private func emit(_ batch: [String:Any]) {
        guard let webView,trusted(webView.url) else { return }
        if pendingBatches.count>=128 { pendingBatches.removeAll();capture?.cancelActive();return }
        var tagged=batch; tagged["session"]=session
        // While the page is busy, moves gather in one batch instead of standing in line.
        if draining,tagged["phase"] as? String=="move",let last=pendingBatches.last,last["phase"] as? String=="move",
           last["pointerId"] as? Int==tagged["pointerId"] as? Int,let before=last["samples"] as? [[String:Any]],let more=tagged["samples"] as? [[String:Any]],before.count+more.count<=256 {
            tagged["samples"]=before+more;pendingBatches[pendingBatches.count-1]=tagged
        } else { pendingBatches.append(tagged) }
        if draining { return }
        draining=true
        Task { @MainActor [weak self] in
            guard let self else { return }
            defer { self.draining=false }
            while !self.pendingBatches.isEmpty {
                guard let webView=self.webView,self.trusted(webView.url) else { self.pendingBatches.removeAll();return }
                let next=self.pendingBatches.removeFirst()
                // Preserve native batch order; no injected script interpolation.
                _ = try? await webView.callAsyncJavaScript("return window.learnPencilHost?.receive(batch) ?? false",
                    arguments:["batch":next],in:nil,contentWorld:.page)
            }
        }
    }
    func cancel() { capture?.cancelActive() }
}

@MainActor
final class NativePencilCapture: UIGestureRecognizer {
    var output: (([String:Any])->Void)?
    private var regions: [PencilRegion]=[]
    private var viewport: CGSize = .zero
    private var active: PencilRegion?
    private var lastTouched: PencilRegion?
    private weak var tracked: UITouch?
    private var pointerId = -1000
    private var lastTime: TimeInterval = -1
    func setRegions(_ next:[PencilRegion],viewport size:CGSize) {
        if let active, !next.contains(active) || size != viewport { cancelActive() }
        if let lastTouched, !next.contains(lastTouched) || size != viewport { self.lastTouched=nil }
        regions=next;viewport=size
    }
    func actionRegion(hover: CGPoint?) -> PencilRegion? {
        guard active==nil else{return nil}
        if let hover {
            guard let view,view.bounds.width>0,view.bounds.height>0,viewport.width>0,viewport.height>0 else{return nil}
            let p=CGPoint(x:hover.x*viewport.width/view.bounds.width,y:hover.y*viewport.height/view.bounds.height)
            return regions.reversed().first(where:{$0.contains(p)})
        }
        if let lastTouched,regions.contains(lastTouched){return lastTouched}
        return regions.count==1 ? regions.first : nil
    }
    private func point(_ touch:UITouch) -> CGPoint? {
        guard let view,view.bounds.width>0,view.bounds.height>0,viewport.width>0,viewport.height>0 else{return nil}
        let p=touch.location(in:view)
        return CGPoint(x:p.x*viewport.width/view.bounds.width,y:p.y*viewport.height/view.bounds.height)
    }
    private func sample(_ touch:UITouch,region:PencilRegion,predicted:Bool=false) -> [String:Any]? {
        guard let p=point(touch),let view else{return nil}
        let n=region.normalized(p)
        let time=touch.timestamp*1000
        guard time.isFinite,time>=lastTime else{return nil}
        if !predicted{lastTime=time}
        let force = touch.maximumPossibleForce>0 ? Double(touch.force/touch.maximumPossibleForce) : 0.5
        return ["x":n.x,"y":n.y,"pressure":max(0,min(1,force)),"time":time,
                "altitude":Double(touch.altitudeAngle),"azimuth":Double(touch.azimuthAngle(in:view))]
    }
    private func send(_ phase:String,_ touches:[UITouch]=[],predicted:[UITouch]=[]) {
        guard let region=active else{return}
        let samples=touches.prefix(256).compactMap { sample($0,region:region) }
        let ahead=predicted.prefix(8).compactMap { sample($0,region:region,predicted:true) }
        output?(["phase":phase,"regionId":region.id,"epoch":region.epoch,"pointerId":pointerId,"samples":samples,"predicted":ahead])
    }
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        guard active==nil,let touch=touches.first(where:{$0.type == .pencil}),let p=point(touch),
              let region=regions.reversed().first(where:{$0.contains(p)}) else {state = .failed;return}
        pointerId = pointerId <= -1_000_000 ? -1000 : pointerId-1
        active=region;lastTouched=region;tracked=touch;lastTime = -1
        state = .began
        send("begin",[touch])
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let tracked,touches.contains(tracked),active != nil else{return}
        state = .changed
        send("move",event.coalescedTouches(for:tracked) ?? [tracked],predicted:event.predictedTouches(for:tracked) ?? [])
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let tracked,touches.contains(tracked),active != nil else{return}
        send("end",event.coalescedTouches(for:tracked) ?? [tracked])
        active=nil;self.tracked=nil;state = .ended
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent) { cancelActive() }
    func cancelActive() {
        guard active != nil else{return}
        send("cancel");active=nil;tracked=nil
        if state == .began || state == .changed { state = .cancelled }
    }
    override func reset() { active=nil;tracked=nil;lastTime = -1;super.reset() }
}
