import AppKit
import WebKit
import UniformTypeIdentifiers
import GoogleSignIn

typealias Reply = (Any?,String?) -> Void
let localScheme = "capacitor"
final class BundleAssets:NSObject,WKURLSchemeHandler{
 let root=Bundle.main.resourceURL!.appendingPathComponent("web",isDirectory:true)
 func webView(_ webView:WKWebView,start task:WKURLSchemeTask){
  guard let url=task.request.url,url.scheme==localScheme,url.host=="localhost",task.request.httpMethod=="GET",url.user==nil,url.password==nil else{task.didFailWithError(URLError(.badURL));return}
  let path=url.path=="/" ? "/index.html":url.path
  let file=root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL.resolvingSymlinksInPath()
  guard file.path.hasPrefix(root.resolvingSymlinksInPath().path+"/"),let data=try? Data(contentsOf:file,options:.mappedIfSafe) else{task.didFailWithError(URLError(.fileDoesNotExist));return}
  let special=["js":"text/javascript","mjs":"text/javascript","wasm":"application/wasm","html":"text/html","css":"text/css","json":"application/json","woff2":"font/woff2","webmanifest":"application/manifest+json"]
  let mime=special[file.pathExtension] ?? UTType(filenameExtension:file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
  task.didReceive(URLResponse(url:url,mimeType:mime,expectedContentLength:data.count,textEncodingName:mime.hasPrefix("text/") ? "utf-8":nil));task.didReceive(data);task.didFinish()
 }
 func webView(_ webView:WKWebView,stop task:WKURLSchemeTask){}
}
@MainActor final class AppController:NSObject,NSApplicationDelegate,WKNavigationDelegate,WKUIDelegate,WKScriptMessageHandlerWithReply{
 var window:NSWindow!,web:WKWebView!;let storage=MacStorage(),inference=MacInference(),capture=MacCapture(),cloud=MacCloud(),account=MacAccount()
 var membership:MacMembershipNative?
 func applicationDidFinishLaunching(_ note:Notification){
  let cfg=WKWebViewConfiguration();cfg.setURLSchemeHandler(BundleAssets(),forURLScheme:localScheme);cfg.websiteDataStore = .default()
  cfg.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"somNative")
  var api:[String:[String]]=["WorkspaceNative":MacStorage.methods+MacCloud.methods,"CapacitorHttp":["request"],"MeetingNative":MacCapture.methods,"MeetingInferenceNative":MacInference.methods]
  if MacAccount.enabled{api["AccountNative"]=MacAccount.methods}
  if MacAccount.enabled,Bundle.main.object(forInfoDictionaryKey:"SOMMacStoreEnabled") as? Bool==true{
   let store=MacMembershipNative(bundle:"co.societyofmind.notebooks.mac",origin:"capacitor://localhost",trusted:{[weak self] frame in frame.isMainFrame && self?.trusted(frame.request.url)==true});store.install(in:cfg.userContentController);membership=store
  }
  let mapping=String(data:try! JSONSerialization.data(withJSONObject:api),encoding:.utf8)!
  let bridge="""
  (()=>{const methods=\(mapping), plugins={}, listeners=new Map();
   for(const [name,keys] of Object.entries(methods)){const p={};for(const k of keys)p[k]=(args={})=>window.webkit.messageHandlers.somNative.postMessage({plugin:name,method:k,args});p.addListener=async(event,cb)=>{const key=name+":"+event;let set=listeners.get(key);if(!set)listeners.set(key,set=new Set());set.add(cb);return {remove:async()=>set.delete(cb)};};plugins[name]=Object.freeze(p);}
   Object.defineProperty(window,'Capacitor',{value:Object.freeze({Plugins:Object.freeze(plugins),getPlatform:()=> 'macos',isNativePlatform:()=>true})});
   Object.defineProperty(window,'__somMacEvent',{value:(plugin,event,data)=>{for(const cb of listeners.get(plugin+':'+event)||[])cb(data);}});
  })();
  """
  cfg.userContentController.addUserScript(WKUserScript(source:bridge,injectionTime:.atDocumentStart,forMainFrameOnly:true))
  web=WKWebView(frame:.zero,configuration:cfg);web.navigationDelegate=self;web.uiDelegate=self
  window=NSWindow(contentRect:NSRect(x:0,y:0,width:1120,height:820),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false);window.title="Notebooks";window.minSize=NSSize(width:400,height:480);window.contentView=web;window.center();window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
  storage.window=window;cloud.window=window;account.window=window;capture.window=window
  inference.emit={ [weak self] event,data in DispatchQueue.main.async{guard let self,let bytes=try? JSONSerialization.data(withJSONObject:data),let json=String(data:bytes,encoding:.utf8) else{return};self.web.evaluateJavaScript("window.__somMacEvent('MeetingInferenceNative','\(event)',\(json))")}}
  web.load(URLRequest(url:URL(string:"capacitor://localhost/index.html")!))
 }
 func application(_ application:NSApplication,open urls:[URL]){for url in urls{_ = GIDSignIn.sharedInstance.handle(url)}}
 func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{true}
 func applicationWillTerminate(_ note:Notification){capture.invalidate();storage.close()}
 func trusted(_ url:URL?)->Bool{url?.scheme==localScheme && url?.host=="localhost"}
 func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
  if trusted(action.request.url),action.targetFrame?.isMainFrame==true{decisionHandler(.allow);return}
  if action.navigationType == .linkActivated,action.sourceFrame.isMainFrame,let url=action.request.url,url.scheme=="https",url.user==nil,url.password==nil{NSWorkspace.shared.open(url)}
  decisionHandler(.cancel)
 }
 func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){
  guard frame.isMainFrame,trusted(frame.request.url),let window else{completionHandler(nil);return};let panel=NSOpenPanel();panel.canChooseFiles=true;panel.canChooseDirectories=parameters.allowsDirectories;panel.allowsMultipleSelection=parameters.allowsMultipleSelection;panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls:nil)}
 }
 func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping Reply){
  guard message.frameInfo.isMainFrame,trusted(message.frameInfo.request.url),let data=message.body as? [String:Any],let plugin=data["plugin"] as? String,let method=data["method"] as? String,let args=data["args"] as? [String:Any] else{replyHandler(nil,"Untrusted native request");return}
  let reply:Reply={value,error in DispatchQueue.main.async{replyHandler(value,error)}}
  switch plugin{
  case "WorkspaceNative":if MacCloud.methods.contains(method){cloud.call(method,args,reply)}else{storage.call(method,args,reply)}
  case "CapacitorHttp":guard method=="request" else{reply(nil,"Invalid request");return};do{_ = try MacCloudRequest(args:args,reply:reply)}catch{reply(nil,"Cloud transport rejected request")}
  case "MeetingInferenceNative":inference.call(method,args,reply)
  case "MeetingNative":capture.call(method,args,reply)
  case "AccountNative":account.call(method,args,reply)
  default:reply(nil,"Unsupported native capability")
  }
 }
 func webView(_ webView:WKWebView,didStartProvisionalNavigation navigation:WKNavigation!){membership?.navigationDidStart()}
 func webView(_ webView:WKWebView,didCommit navigation:WKNavigation!){membership?.navigationDidCommit()}
 func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){membership?.navigationDidFail()}
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  guard CommandLine.arguments.contains("--som-mac-smoke") else{return}
  let recordingPanelProof=RecordingFloatingSurface.smoke()
  let nativeFolderProof:Any
  do{nativeFolderProof=try PortableFolderSmoke.run()}catch{nativeFolderProof=["error":"Native portable folder fixture failed"]}
  let js="""
  let start=Date.now();while(!document.getElementById('quickNote')?.onclick&&Date.now()-start<20000)await new Promise(r=>setTimeout(r,100));
  const button=document.getElementById('quickNote');if(button?.onclick)button.click();
  while(document.getElementById('editor')?.hidden&&Date.now()-start<30000)await new Promise(r=>setTimeout(r,100));
  const model=await Capacitor.Plugins.MeetingInferenceNative.probe();
  return {origin:location.origin,secure:isSecureContext,crypto:!!crypto.subtle,idb:!!indexedDB,canvas:!!document.querySelector('canvas'),model,editorLoaded:!!document.getElementById('editor')&&!document.getElementById('editor').hidden};
  """
  Task{@MainActor in
     let value:Any,error:String
     do{value=(try await web.callAsyncJavaScript(js,arguments:[:],in:nil,contentWorld:.page)) ?? NSNull();error=""}
     catch let failure{value=NSNull();error=failure.localizedDescription}
     let nativeVADProof:Any
     do{
      guard let path=ProcessInfo.processInfo.environment["SOM_NATIVE_VAD_SMOKE_FILE"],path.hasPrefix("/") else{throw LocalInferenceError.invalid}
      let file=URL(fileURLWithPath:path),token=InferenceCancellation(seconds:30)
      let silence=try MeetingSileroVAD.classify([Float](repeating:0,count:16000),model:file,token:token)
      let preserved=try MeetingSileroVAD.classify([0.3,0.25,0.2,0.25],duration:0.128)
      nativeVADProof=["nativeExactSilence":silence.silence,"weakContextPreserved":!preserved.silence && preserved.uncertain]
     }catch{nativeVADProof=["error":"Exact native Silero VAD smoke failed"]}
     let audioImportProof:Any
     do{audioImportProof=try await Task.detached(priority:.userInitiated){try MeetingAudioImportSmoke.run()}.value}catch{audioImportProof=["error":"Synthetic long compressed audio importer failed"]}
     let onlineProof:Any
     if #available(macOS 15.0,*){do{onlineProof=try await OnlineAudioSmoke.run()}catch{onlineProof=["error":"Synthetic native audio encoder failed"]}}else{onlineProof=["unsupported":true]}
     if let bytes=try? JSONSerialization.data(withJSONObject:["result":value,"error":error,"nativeFolderProof":nativeFolderProof,"recordingPanelProof":recordingPanelProof,"onlineAudioProof":onlineProof,"audioImportProof":audioImportProof,"nativeVADProof":nativeVADProof]){FileHandle.standardOutput.write(bytes);FileHandle.standardOutput.write(Data("\n".utf8))}
     NSApp.terminate(nil)
  }
 }
}
// AppKit enters on the process main thread. Establish the actor scope explicitly
// rather than asking the compiler to infer isolation for top-level statements.
MainActor.assumeIsolated {
 let app=NSApplication.shared,delegate=AppController()
 app.setActivationPolicy(.regular);app.delegate=delegate;app.run()
}
