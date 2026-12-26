import AppKit

/// The panel never activates this app or shows any notebook/account information.
/// The OS remains in control of secure/system windows and active Spaces.
final class RecordingPanel:NSPanel {
 override var canBecomeKey:Bool{false}
 override var canBecomeMain:Bool{false}
}
@MainActor final class RecordingFloatingSurface:NSObject {
 private var panel:RecordingPanel?
 private var timer:Timer?,status:(()->[String:Any]?)?,pause:(()->Void)?,stop:(()->Void)?
 private var label=NSTextField(labelWithString:""),pauseButton:NSButton?
 private var sessionVisible=true,screenAwake=true,enabled=true
 override init(){super.init();let nc=NSWorkspace.shared.notificationCenter
  nc.addObserver(self,selector:#selector(sessionHidden),name:NSWorkspace.sessionDidResignActiveNotification,object:nil)
  nc.addObserver(self,selector:#selector(sessionShown),name:NSWorkspace.sessionDidBecomeActiveNotification,object:nil)
  nc.addObserver(self,selector:#selector(screenHidden),name:NSWorkspace.screensDidSleepNotification,object:nil)
  nc.addObserver(self,selector:#selector(screenShown),name:NSWorkspace.screensDidWakeNotification,object:nil)
 }
 deinit{NSWorkspace.shared.notificationCenter.removeObserver(self);timer?.invalidate()}
 @objc private func sessionHidden(){sessionVisible=false;panel?.orderOut(nil)}
 @objc private func sessionShown(){sessionVisible=true;refresh()}
 @objc private func screenHidden(){screenAwake=false;panel?.orderOut(nil)}
 @objc private func screenShown(){screenAwake=true;refresh()}
 func setEnabled(_ value:Bool){enabled=value;if value{refresh()}else{panel?.orderOut(nil)}}
 func bind(status:@escaping()->[String:Any]?,pause:@escaping()->Void,stop:@escaping()->Void){self.status=status;self.pause=pause;self.stop=stop;timer?.invalidate();let timer=Timer(timeInterval:1,repeats:true){[weak self] _ in DispatchQueue.main.async{self?.refresh()}};self.timer=timer;RunLoop.main.add(timer,forMode:.common);refresh()}
 func end(){timer?.invalidate();timer=nil;status=nil;pause=nil;stop=nil;panel?.orderOut(nil)}
 private func createPanel(){
  let p=RecordingPanel(contentRect:NSRect(x:0,y:0,width:252,height:74),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
  p.isOpaque=false;p.backgroundColor = .clear;p.level = .floating;p.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.stationary,.ignoresCycle];p.hidesOnDeactivate=false;p.isFloatingPanel=true;p.hasShadow=true;p.isMovableByWindowBackground=true;p.becomesKeyOnlyIfNeeded=true;p.isReleasedWhenClosed=false
  let box=NSVisualEffectView();box.material = .hudWindow;box.blendingMode = .behindWindow;box.state = .active;box.wantsLayer=true;box.layer?.cornerRadius=12
  label.font=NSFont.monospacedDigitSystemFont(ofSize:14,weight:.semibold);label.alignment = .center;label.setAccessibilityLabel("Recording elapsed time")
  let pause=NSButton(title:"Pause",target:self,action:#selector(onPause));let stop=NSButton(title:"Stop",target:self,action:#selector(onStop));let hide=NSButton(title:"Hide",target:self,action:#selector(onHide));pauseButton=pause
  for b in [pause,stop,hide]{b.bezelStyle = .rounded;b.controlSize = .small}
  let controls=NSStackView(views:[pause,stop,hide]);controls.orientation = .horizontal;controls.spacing=6;controls.alignment = .centerY
  let content=NSStackView(views:[label,controls]);content.orientation = .vertical;content.alignment = .centerX;content.spacing=8;content.translatesAutoresizingMaskIntoConstraints=false
  box.addSubview(content);NSLayoutConstraint.activate([content.centerXAnchor.constraint(equalTo:box.centerXAnchor),content.centerYAnchor.constraint(equalTo:box.centerYAnchor)])
  p.contentView=box;let frame=NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1024,height:768);p.setFrameOrigin(NSPoint(x:frame.maxX-270,y:frame.maxY-94));panel=p
 }
 func refresh(){
  guard let info=status?(),let state=info["state"] as? String,["recording","paused"].contains(state) else{if status != nil{end()};return}
  guard enabled,sessionVisible,screenAwake else{panel?.orderOut(nil);return}
  if panel==nil{createPanel()}
  let seconds=max(0,min(8*3600,(info["recordedMs"] as? Int ?? info["elapsedMs"] as? Int ?? 0)/1000))
  let time=seconds>=3600 ? String(format:"%d:%02d:%02d",seconds/3600,(seconds/60)%60,seconds%60):String(format:"%02d:%02d",seconds/60,seconds%60)
  label.stringValue=(state=="paused" ? "Paused  ":"Recording  ")+time
  pauseButton?.title=state=="paused" ? "Resume…":"Pause"
  // orderFrontRegardless makes the nonactivating panel visible without using
  // makeKeyAndOrderFront or activating Notebooks.
  if panel?.isVisible != true{panel?.orderFrontRegardless()}
 }
 static func smoke()->[String:Bool]{
  let surface=RecordingFloatingSurface();var state="recording",paused=false,stopped=false
  surface.bind(status:{["state":state,"recordedMs":12345]},pause:{state="paused";paused=true},stop:{state="stopped";stopped=true})
  let shown=surface.panel?.isVisible==true,nonactivating=surface.panel?.styleMask.contains(.nonactivatingPanel)==true && surface.panel?.canBecomeKey==false && surface.panel?.canBecomeMain==false
  let floating=surface.panel?.level == .floating && surface.panel?.hidesOnDeactivate==false
  surface.onPause();let pausedShown=paused && surface.label.stringValue=="Paused  00:12"
  surface.onStop();let hidden=stopped && surface.panel?.isVisible==false
  surface.end();return ["shown":shown,"nonactivating":nonactivating,"floating":floating,"pause":pausedShown,"hiddenOnStop":hidden]
 }
 @objc private func onPause(){pause?();refresh()}
 @objc private func onStop(){stop?();refresh()}
 @objc private func onHide(){setEnabled(false)}
}
