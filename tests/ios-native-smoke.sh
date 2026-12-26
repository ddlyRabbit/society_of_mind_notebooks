#!/usr/bin/env bash
# Run only on an expendable GitHub macOS runner. Add a temporary simulator-only
# bridge test hook to the checkout; never build/publish a release with the hook.
set -euo pipefail
src=ios/App/App/SceneDelegate.swift
original="$(mktemp)"
project=ios/App/App.xcodeproj/project.pbxproj
original_project="$(mktemp)"
cp "$src" "$original"
cp "$project" "$original_project"
trap 'cp "$original" "$src"; cp "$original_project" "$project"; rm -f "$original" "$original_project" ios/App/App/public/native-editor-smoke.js ios/App/App/CISimulator.entitlements ios/App/App.xcodeproj/xcshareddata/xcschemes/NotebooksLayoutCI.xcscheme; rm -rf ios/App/LayoutUITests' EXIT
cp tests/native-editor-smoke.js ios/App/App/public/native-editor-smoke.js
cat tests/continuous-native-check.js >> ios/App/App/public/native-editor-smoke.js
if (( ${SOM_NATIVE_SOAK_MINUTES:-0} > 0 )); then cat tests/native-soak.js >> ios/App/App/public/native-editor-smoke.js; fi
python3 - <<'PY'
from pathlib import Path
p=Path('ios/App/App/SceneDelegate.swift')
s=p.read_text()
needle='        bridge?.registerPluginInstance(HandwritingNative())'
hook=r'''
#if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--notebooks-ci-smoke") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                self?.runNotebooksCISmoke()
            }
        }
#endif
'''
method=r'''
#if DEBUG && targetEnvironment(simulator)
    private func runNotebooksCISmoke(attempt: Int = 0) {
        guard attempt < 60 else { return }
        guard let loadedWebView = self.webView else { return }
        loadedWebView.evaluateJavaScript("Boolean(document.querySelector('#newNotebook')?.onclick)") { [weak self] value, error in
            if (value as? Bool) == true { self?.executeNotebooksCISmoke() }
            else { DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { self?.runNotebooksCISmoke(attempt: attempt + 1) } }
        }
    }
    @MainActor private func verifyNotebooksSafeLayout(_ webView: WKWebView,variant: String) async throws -> [[String:Any]] {
        func fail(_ message:String) -> NSError { NSError(domain:"NotebooksCILayout",code:1,userInfo:[NSLocalizedDescriptionKey:message]) }
        guard let scene = view.window?.windowScene else { throw fail("Native app scene unavailable") }
        var results:[[String:Any]] = []
        guard ["portrait-light","portrait-dark","landscape-dark","landscape-light"].contains(variant) else {throw fail("Invalid layout variant")}
        let probes:[(String,Bool,UIUserInterfaceStyle)] = [(variant,variant.hasPrefix("landscape"),variant.hasSuffix("dark") ? .dark : .light)]
        for (label,landscape,style) in probes {
            overrideUserInterfaceStyle = style
            // Rotation is driven by XCUIDevice in the actual UI runner. A
            // programmatic geometry request can be ignored in windowed iPadOS.
            // Never pretend the requested orientation became actual.
            var metrics:[String:Any] = [:]
            var matched = false
            for _ in 0..<80 {
                try await Task.sleep(nanoseconds:100_000_000)
                view.layoutIfNeeded()
                guard scene.interfaceOrientation.isLandscape == landscape,
                      landscape == (webView.bounds.width > webView.bounds.height),
                      webView.bounds.width > 0,webView.bounds.height > 0 else { continue }
                let value = try await webView.callAsyncJavaScript("""
                const top=document.querySelector('.top'),brand=document.querySelector('.brand'),storage=document.querySelector('#cloudOpen'),shell=document.querySelector('.shell');
                const t=top.getBoundingClientRect(),b=brand.getBoundingClientRect(),s=storage.getBoundingClientRect(),sh=shell.getBoundingClientRect(),css=getComputedStyle(top);
                return {w:innerWidth,h:innerHeight,top:t.top,headerHeight:t.height,paddingTop:parseFloat(css.paddingTop),brandLeft:b.left,brandRight:b.right,brandTop:b.top,storageRight:s.right,shellBottom:sh.bottom,background:css.backgroundColor,dark:matchMedia('(prefers-color-scheme: dark)').matches};
                """,arguments:[:],in:nil,contentWorld:.page)
                metrics = value as? [String:Any] ?? [:]
                guard metrics["dark"] as? Bool == (style == .dark),
                      let w=metrics["w"] as? Double,let h=metrics["h"] as? Double,
                      abs(w-Double(webView.bounds.width))<3,abs(h-Double(webView.bounds.height))<3 else { continue }
                matched=true;break
            }
            guard matched else { throw fail("Actual XCUIDevice orientation/appearance/viewport did not settle: "+label+" scene="+String(scene.interfaceOrientation.rawValue)+" bounds="+String(describing:webView.bounds)+" safe="+String(describing:view.safeAreaLayoutGuide.layoutFrame)+" "+String(describing:metrics)) }
            let safe = view.safeAreaLayoutGuide.layoutFrame, actual=webView.frame, insets=view.safeAreaInsets, scroll=webView.scrollView.adjustedContentInset
            guard abs(actual.minX-safe.minX)<1,abs(actual.minY-safe.minY)<1,
                  abs(actual.maxX-safe.maxX)<1,abs(actual.maxY-safe.maxY)<1,
                  abs(scroll.top)<1,abs(scroll.bottom)<1,abs(scroll.left)<1,abs(scroll.right)<1 else { throw fail("WebView outside actual UIKit safe area or duplicated scroll inset: "+label) }
            guard insets.top>0 || insets.bottom>0 || insets.left>0 || insets.right>0 else { throw fail("Simulator safe area unexpectedly zero: "+label) }
            let w=metrics["w"] as? Double ?? -1,h=metrics["h"] as? Double ?? -1
            let expectedHeader:Double = w<=720 ? 56 : 66
            guard abs(metrics["top"] as? Double ?? -100)<1,
                  abs((metrics["headerHeight"] as? Double ?? -100)-expectedHeader)<1,
                  abs(metrics["paddingTop"] as? Double ?? -100)<1,
                  (metrics["brandTop"] as? Double ?? -1)>=0,
                  (metrics["brandLeft"] as? Double ?? -1)>=0,
                  (metrics["brandRight"] as? Double ?? 1e6)<=w+1,
                  (metrics["storageRight"] as? Double ?? 1e6)<=w+1,
                  abs((metrics["shellBottom"] as? Double ?? -100)-h)<3 else { throw fail("HTML top controls clipped or double safe padding: "+label+" "+String(describing:metrics)) }
            let expectedBackground = style == .dark ? "rgb(32, 32, 39)" : "rgb(255, 253, 248)"
            guard metrics["background"] as? String == expectedBackground, preferredStatusBarStyle == (style == .dark ? .lightContent : .darkContent) else { throw fail("Native/web appearance mismatch: "+label) }
            var red:CGFloat=0,green:CGFloat=0,blue:CGFloat=0,alpha:CGFloat=0
            guard view.backgroundColor?.resolvedColor(with:traitCollection).getRed(&red,green:&green,blue:&blue,alpha:&alpha)==true,
                  abs(red-(style == .dark ? 32.0/255.0 : 1.0))<0.01,
                  abs(green-(style == .dark ? 32.0/255.0 : 253.0/255.0))<0.01,
                  abs(blue-(style == .dark ? 39.0/255.0 : 248.0/255.0))<0.01 else { throw fail("Safe-area surface theme mismatch: "+label) }
            var record=metrics;record["label"]=label;record["nativeSafeInsets"]=[insets.top,insets.left,insets.bottom,insets.right];record["nativeFrame"]=[actual.minX,actual.minY,actual.width,actual.height]
            results.append(record)
        }
        return results
    }
    @MainActor private func publishLayoutMarker(_ message:String) {
        let frame=view.safeAreaLayoutGuide.layoutFrame, label=UILabel(frame:CGRect(x:frame.minX+8,y:frame.maxY-28,width:min(frame.width-16,380),height:26))
        label.font=UIFont.systemFont(ofSize:11);label.numberOfLines=1;label.text=message;label.backgroundColor = .systemBackground
        label.isAccessibilityElement=true;label.accessibilityIdentifier="NotebooksCILayoutResult";label.accessibilityLabel=message;view.addSubview(label)
    }
    @MainActor private func verifyNativeExportPicker(_ webView:WKWebView,mode:String) async throws {
        func fail(_ text:String)->NSError{NSError(domain:"NotebooksCIExport",code:1,userInfo:[NSLocalizedDescriptionKey:text])}
        guard ["share","save"].contains(mode),presentedViewController==nil else{throw fail("Invalid or busy native export presenter")}
        // Produce a real synthetic PDF, no user content or provider data.
        let renderer=UIGraphicsPDFRenderer(bounds:CGRect(x:0,y:0,width:100,height:100))
        let bytes=renderer.pdfData{context in context.beginPage();UIColor.black.setFill();context.cgContext.fill(CGRect(x:10,y:10,width:20,height:20))}
        let probe=try await webView.callAsyncJavaScript("""
          const n=window.Capacitor.Plugins.WorkspaceNative,scope=crypto.randomUUID(),foreign=crypto.randomUUID();
          const {token}=await n.createTransfer({name:'ci-synthetic.pdf',size:size});
          const chunk=await n.writeChunk({token,offset:0,base64:base64});
          const stale=(await n.prepareTransferExport({token,name:'ci-synthetic.pdf',mimeType:'application/pdf',scope})).token;
          let foreignDenied=false,staleDenied=false;
          try{await n.presentTransferExport({token:stale,scope:foreign,mode})}catch{foreignDenied=true}
          await n.discardTransferExport({token:stale,scope});
          try{await n.presentTransferExport({token:stale,scope,mode})}catch{staleDenied=true}
          if(!foreignDenied||!staleDenied)throw Error('Invalid scoped token could present');
          const prepared=(await n.prepareTransferExport({token,name:'ci-synthetic.pdf',mimeType:'application/pdf',scope})).token;
          window.__ciExport={token,prepared,scope};
          window.__ciExportResult=null;
          n.presentTransferExport({token:prepared,scope,mode}).then(value=>{window.__ciExportResult=value}).catch(error=>{window.__ciExportResult={error:String(error)}});
          return {foreignDenied,staleDenied};
          """,arguments:["size":bytes.count,"base64":bytes.base64EncodedString(),"mode":mode],in:nil,contentWorld:.page) as? [String:Any]
        guard probe?["foreignDenied"] as? Bool==true,probe?["staleDenied"] as? Bool==true else{throw fail("Scoped token denial failed")}
        for _ in 0..<80 {
            if let sheet=presentedViewController,sheet.viewIfLoaded?.window != nil,!sheet.isBeingPresented{break}
            try await Task.sleep(nanoseconds:100_000_000)
        }
        guard let sheet=presentedViewController,sheet.viewIfLoaded?.window != nil else{throw fail("Native picker did not actually appear")}
        guard mode=="share" ? sheet is UIActivityViewController : sheet is UIDocumentPickerViewController else{throw fail("Wrong UIKit picker type")}
        // Evidence before dismissal: real controller attached to screen.
        // No recipient or destination is selected and nothing is transmitted.
        await withCheckedContinuation{(done:CheckedContinuation<Void,Never>) in sheet.dismiss(animated:false){done.resume()}}
        guard presentedViewController==nil else{throw fail("Native picker did not dismiss")}
        let consumed=try await webView.callAsyncJavaScript("""
          const n=window.Capacitor.Plugins.WorkspaceNative,{token,prepared,scope}=window.__ciExport;
          let denied=false;try{await n.presentTransferExport({token:prepared,scope,mode})}catch{denied=true}
          await n.discardTransferExport({token:prepared,scope});await n.releaseTransfer({token});
          return denied;
          """,arguments:["mode":mode],in:nil,contentWorld:.page) as? Bool
        guard consumed==true,presentedViewController==nil else{throw fail("Presented export token was reusable")}
    }
    private func executeNotebooksCISmoke() {
        guard let scriptURL = Bundle.main.url(forResource: "native-editor-smoke", withExtension: "js", subdirectory: "public"),
              let script = try? String(contentsOf: scriptURL, encoding: .utf8),
              let webView = self.webView else { return }
        let args=ProcessInfo.processInfo.arguments,layoutOnly=args.contains("--notebooks-ci-layout-only")
        if let index=args.firstIndex(of:"--notebooks-ci-export-only"),args.count>index+1{
            let mode=args[index+1]
            Task{@MainActor in
                do{try await verifyNativeExportPicker(webView,mode:mode);publishLayoutMarker("PASS native export "+mode)}
                catch{publishLayoutMarker("FAIL native export "+mode+": "+error.localizedDescription)}
            }
            return
        }
        let variant: String
        if let i=args.firstIndex(of:"--notebooks-ci-layout-variant"),args.count>i+1{variant=args[i+1]}else{variant="portrait-light"}
        let output = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent(layoutOnly ? "notebooks-ios-layout-"+variant+".json" : "notebooks-ci-smoke-result.json")
        Task { @MainActor in
            var data: [String: Any]
            do {
                let layout=try await verifyNotebooksSafeLayout(webView,variant:variant)
                if layoutOnly {
                    data=["ok":true,"layout":layout,"layoutOnly":true,"variant":variant]
                    if let json=try? JSONSerialization.data(withJSONObject:data){try? json.write(to:output)}
                    publishLayoutMarker("PASS "+variant)
                    return
                }
                let value = try await webView.callAsyncJavaScript(script + "\nif(typeof nativeSoakWave==='function'){window.__qaWave=nativeSoakWave;}\ntry { return {passed:true,result:await nativeEditorSmoke()}; } catch(e) { return {passed:false,error:String(e?.message||e)+\"\\n\"+String(e?.stack||\"\"),phase:globalThis.__notebooksSmokePhase||\"initial\"}; }", arguments: [:], in: nil, contentWorld: .page)
                let result = value as? [String: Any] ?? [:]
                data = ["ok": result["passed"] as? Bool ?? false, "result": result["result"] ?? NSNull(), "error": result["error"] ?? NSNull(), "phase": result["phase"] ?? NSNull(), "layout":layout]
                if result["passed"] as? Bool == true,
                   let index = ProcessInfo.processInfo.arguments.firstIndex(of: "--notebooks-ci-soak-minutes"),
                   ProcessInfo.processInfo.arguments.count > index + 1,
                   let minutes = Int(ProcessInfo.processInfo.arguments[index + 1]), minutes > 0 && minutes <= 60 {
                    UIApplication.shared.isIdleTimerDisabled = true
                    defer { UIApplication.shared.isIdleTimerDisabled = false }
                    let start = ProcessInfo.processInfo.systemUptime
                    let checkpoint = output.deletingLastPathComponent().appendingPathComponent("notebooks-ios-soak.jsonl")
                    FileManager.default.createFile(atPath: checkpoint.path, contents: nil)
                    let log = try FileHandle(forWritingTo: checkpoint)
                    defer { try? log.close() }
                    var wave = 0, cloud = 0, pdf = 0, ocr = 0
                    while ProcessInfo.processInfo.systemUptime - start < Double(minutes * 60) {
                        let value = try await webView.callAsyncJavaScript("try { return {passed:true,result:await window.__qaWave(wave)}; } catch(e) { return {passed:false,error:String(e?.message||e),phase:globalThis.__notebooksSmokePhase||'unknown',diagnostic:globalThis.__notebooksSoakDiagnostic||null}; }", arguments: ["wave":wave], in: nil, contentWorld: .page)
                        let envelope = value as? [String: Any] ?? [:]
                        guard envelope["passed"] as? Bool == true, let r = envelope["result"] as? [String: Any] else {
                            data["ok"] = false
                            data["soakError"] = envelope
                            break
                        }
                        wave += 1
                        cloud += r["cloudChecks"] as? Int ?? 0
                        pdf += r["pdfChecks"] as? Int ?? 0
                        ocr += r["ocrChecks"] as? Int ?? 0
                        var record = r.filter { !["noteId","pageId","title"].contains($0.key) }
                        record["elapsedSeconds"] = ProcessInfo.processInfo.systemUptime - start
                        try log.write(contentsOf: JSONSerialization.data(withJSONObject: record))
                        try log.write(contentsOf: Data([10]))
                    }
                    let elapsed = ProcessInfo.processInfo.systemUptime - start
                    data["soak"] = ["elapsedSeconds":elapsed,"waves":wave,"cloudChecks":cloud,"pdfChecks":pdf,"ocrChecks":ocr]
                    if elapsed < Double(minutes * 60) || wave < minutes || cloud == 0 || pdf == 0 || ocr == 0 { data["ok"] = false }
                }
            } catch {
                let ns = error as NSError
                data = ["ok": false, "error": error.localizedDescription, "domain": ns.domain, "code": ns.code, "javascriptMessage": String(describing: ns.userInfo["WKJavaScriptExceptionMessage"] ?? ""), "javascriptLine": String(describing: ns.userInfo["WKJavaScriptExceptionLineNumber"] ?? "")]
            }
            if let json = try? JSONSerialization.data(withJSONObject: data) { try? json.write(to: output) }
            if layoutOnly { publishLayoutMarker("FAIL "+variant+": "+String(describing:data["error"] ?? "unknown")) }
        }
    }
#endif
'''
assert needle in s
if 'import WebKit' not in s: s=s.replace('import UIKit','import UIKit\nimport WebKit',1)
s=s.replace(needle,needle+hook,1).replace('\n}\n\nclass SceneDelegate',method+'\n}\n\nclass SceneDelegate',1)
p.write_text(s)
PY
# Xcode signs the actual simulator target and all nested code together. Do not
# replace its signatures afterward. Test-specific Keychain identity is local
# to this disposable simulator and never used on a device or release build.
cat > ios/App/App/CISimulator.entitlements <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>application-identifier</key><string>TESTTEAM01.co.societyofmind.notebooks</string>
<key>keychain-access-groups</key><array><string>TESTTEAM01.co.societyofmind.notebooks</string></array>
</dict></plist>
PLIST
python3 - <<'PY'
from pathlib import Path
p=Path('ios/App/App.xcodeproj/project.pbxproj')
s=p.read_text()
needle='504EC3171FED79650016851F /* Debug */ = {'
assert needle in s
i=s.index(needle)
head=s[:i];rest=s[i:]
assert 'CODE_SIGN_STYLE = Automatic;' in rest
end=rest.index('/* Release */ = {')
debug,tail=rest[:end],rest[end:]
assert debug.count('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;')==1
debug=debug.replace('CODE_SIGN_STYLE = Automatic;','CODE_SIGN_STYLE = Manual;',1)
debug=debug.replace('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;','CODE_SIGN_ENTITLEMENTS = App/CISimulator.entitlements;',1)
rest=debug+tail
p.write_text(head+rest)
PY
mkdir -p ios/App/LayoutUITests
cp tests/ios-layout-ui.swift ios/App/LayoutUITests/NotebooksLayoutUITests.swift
ruby -e 'require "xcodeproj"' 2>/dev/null || gem install --user-install xcodeproj -v 1.27.0 --no-document
ruby tests/ios-layout-project.rb
xcodebuild -list -project ios/App/App.xcodeproj
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme NotebooksLayoutCI -destination 'generic/platform=iOS Simulator' -configuration Debug CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=YES CODE_SIGN_IDENTITY=- ENABLE_DEBUG_DYLIB=NO -derivedDataPath /tmp/notebooks-ios build
sim="$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];print(next(x["udid"] for k,v in reversed(list(d.items())) if k=="com.apple.CoreSimulator.SimRuntime.iOS-26-2" for x in v if x["isAvailable"] and "iPhone" in x["name"]))')"
app=/tmp/notebooks-ios/Build/Products/Debug-iphonesimulator/App.app
codesign --verify --deep --strict "$app"
codesign -d --entitlements :- "$app"
xcrun simctl spawn "$sim" log show --last 1m --style compact --predicate 'process == "SpringBoard" && eventMessage CONTAINS "co.societyofmind.notebooks"' >/tmp/notebooks-ios-log.txt || true
run_layout_tests() {
  local device="$1" label="$2"
  xcrun simctl boot "$device" || true
  xcrun simctl bootstatus "$device" -b
  # Real XCTest device orientation drives UIKit; use the exact selected
  # simulator and disable parallel cloning. Four variants are mandatory.
  local result=0
  local filter=()
  if [[ "${SOM_NATIVE_EXPORT_ONLY:-0}" == 1 ]]; then filter=(-only-testing:NotebooksLayoutUITests/NotebooksLayoutUITests/testActualSyntheticNativeShareAndSavePickers); fi
  xcodebuild -quiet -project ios/App/App.xcodeproj -scheme NotebooksLayoutCI -destination "platform=iOS Simulator,id=$device" -configuration Debug CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=YES CODE_SIGN_IDENTITY=- ENABLE_DEBUG_DYLIB=NO -derivedDataPath /tmp/notebooks-ios -parallel-testing-enabled NO -resultBundlePath "/tmp/notebooks-$label-layout.xcresult" "${filter[@]}" test || result=$?
  local data
  data="$(xcrun simctl get_app_container "$device" co.societyofmind.notebooks data || true)"
  mkdir -p "/tmp/notebooks-$label-layout-results"
  if [[ -n "$data" ]]; then cp "$data/Documents"/notebooks-ios-layout-*.json "/tmp/notebooks-$label-layout-results/" 2>/dev/null || true; fi
  xcrun simctl io "$device" screenshot "/tmp/notebooks-$label-layout.png" || true
  if (( result != 0 )); then cat "/tmp/notebooks-$label-layout-results/"*.json 2>/dev/null || true; return "$result"; fi
  if [[ "${SOM_NATIVE_EXPORT_ONLY:-0}" == 1 ]]; then
    xcrun xcresulttool get test-results summary --path "/tmp/notebooks-$label-layout.xcresult" | python3 -c 'import json,sys;r=json.load(sys.stdin);assert r["passedTests"]==1 and r["failedTests"]==0 and r["skippedTests"]==0,r;print(r)'
    echo "PASS actual $label native share and Save picker presentation/dismissal"
    return
  fi
  python3 - "$label" <<'PYLAYOUT'
import json,sys,pathlib
label=sys.argv[1];base=pathlib.Path('/tmp/notebooks-'+label+'-layout-results')
variants=['portrait-light','portrait-dark','landscape-dark','landscape-light']
for variant in variants:
 r=json.load(open(base/('notebooks-ios-layout-'+variant+'.json')))
 assert r.get('ok') and r.get('layoutOnly') and r.get('variant')==variant and len(r['layout'])==1,r
 assert r['layout'][0]['label']==variant,r
 print(label,variant,r['layout'][0])
print('PASS actual '+label+' native safe geometry, portrait/landscape, light/dark')
PYLAYOUT
}
ipad="$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];print(next(x["udid"] for k,v in reversed(list(d.items())) if k=="com.apple.CoreSimulator.SimRuntime.iOS-26-2" for x in v if x["isAvailable"] and "iPad" in x["name"]))')"
run_layout_tests "$ipad" ipad
xcrun simctl io "$ipad" screenshot /tmp/notebooks-ipad-layout.png || true
xcrun simctl terminate "$ipad" co.societyofmind.notebooks || true
xcrun simctl shutdown "$ipad" || true
run_layout_tests "$sim" iphone
if [[ "${SOM_NATIVE_EXPORT_ONLY:-0}" == 1 ]]; then exit 0; fi
xcrun simctl io "$sim" screenshot /tmp/notebooks-iphone-layout.png || true
# Remove only the disposable simulator test installation; fresh app short
# smoke must not observe stale diagnostic files or state.
xcrun simctl terminate "$sim" co.societyofmind.notebooks || true
xcrun simctl uninstall "$sim" co.societyofmind.notebooks || true
xcrun simctl install "$sim" "$app"
if ! xcrun simctl launch "$sim" co.societyofmind.notebooks --notebooks-ci-smoke --notebooks-ci-soak-minutes "${SOM_NATIVE_SOAK_MINUTES:-0}"; then
  xcrun simctl spawn "$sim" log show --last 3m --style compact --predicate '(process == "SpringBoard" || process == "runningboardd" || process == "amfid" || process == "securityd" || process == "kernel") && (eventMessage CONTAINS[c] "co.societyofmind.notebooks" || eventMessage CONTAINS[c] "signature" || eventMessage CONTAINS[c] "entitlement")' > /tmp/notebooks-ios-log.txt || true
  tail -100 /tmp/notebooks-ios-log.txt
  exit 1
fi
data="$(xcrun simctl get_app_container "$sim" co.societyofmind.notebooks data)"
for k in $(seq 1 $((240 + ${SOM_NATIVE_SOAK_MINUTES:-0} * 60))); do
  if [[ -f "$data/Documents/notebooks-ios-soak.jsonl" ]]; then
    cp "$data/Documents/notebooks-ios-soak.jsonl" /tmp/notebooks-ios-soak.jsonl
    if (( k % 30 == 0 )); then tail -1 /tmp/notebooks-ios-soak.jsonl; ps -axo rss,comm | grep -E "App.app/App|WebKit.WebContent|WebKit.Networking" | head -12 >> /tmp/notebooks-ios-memory.txt || true; fi
  fi
  if [[ -f "$data/Documents/notebooks-ci-smoke-result.json" ]]; then
    xcrun simctl io "$sim" screenshot /tmp/notebooks-ios-runtime.png || true
    cat "$data/Documents/notebooks-ci-smoke-result.json"
    python3 - "$data/Documents/notebooks-ci-smoke-result.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
assert r.get('ok') and len(r['layout'])==1 and r['result']['platform']=='ios' and all(r['result']['continuousResult'].values()) and r['result']['inkRendered'] and r['result']['pages']==4 and r['result']['pencilHost'] and r['result']['handwriting']['verified'],r
print('PASS native iOS Simulator WebView runtime, Keychain, Pencil host acknowledgement, actual Vision synthetic OCR, notebook persistence, ink rendering, course fixture sync')
PY
    exit 0
  fi
  sleep 1
done
echo "Native iOS smoke timed out"
xcrun simctl io "$sim" screenshot /tmp/notebooks-ios-runtime.png || true
exit 1
