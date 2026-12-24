#!/usr/bin/env bash
# Run only on an expendable GitHub macOS runner. Add a temporary simulator-only
# bridge test hook to the checkout; never build/publish a release with the hook.
set -euo pipefail
src=ios/App/App/SceneDelegate.swift
original="$(mktemp)"
cp "$src" "$original"
trap 'cp "$original" "$src"; rm -f "$original" ios/App/App/public/native-editor-smoke.js' EXIT
cp tests/native-editor-smoke.js ios/App/App/public/native-editor-smoke.js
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
    private func executeNotebooksCISmoke() {
        guard let scriptURL = Bundle.main.url(forResource: "native-editor-smoke", withExtension: "js", subdirectory: "public"),
              let script = try? String(contentsOf: scriptURL, encoding: .utf8),
              let webView = self.webView else { return }
        let output = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("notebooks-ci-smoke-result.json")
        Task { @MainActor in
            let data: [String: Any]
            do {
                let value = try await webView.callAsyncJavaScript(script + "\ntry { return {passed:true,result:await nativeEditorSmoke()}; } catch(e) { return {passed:false,error:String(e?.message||e)+\"\\n\"+String(e?.stack||\"\"),phase:globalThis.__notebooksSmokePhase||\"initial\"}; }", arguments: [:], in: nil, contentWorld: .page)
                let result = value as? [String: Any] ?? [:]
                data = ["ok": result["passed"] as? Bool ?? false, "result": result["result"] ?? NSNull(), "error": result["error"] ?? NSNull(), "phase": result["phase"] ?? NSNull()]
            } catch {
                let ns = error as NSError
                data = ["ok": false, "error": error.localizedDescription, "domain": ns.domain, "code": ns.code, "javascriptMessage": String(describing: ns.userInfo["WKJavaScriptExceptionMessage"] ?? ""), "javascriptLine": String(describing: ns.userInfo["WKJavaScriptExceptionLineNumber"] ?? "")]
            }
            if let json = try? JSONSerialization.data(withJSONObject: data) { try? json.write(to: output) }
        }
    }
#endif
'''
assert needle in s
if 'import WebKit' not in s: s=s.replace('import UIKit','import UIKit\nimport WebKit',1)
s=s.replace(needle,needle+hook,1).replace('\n}\n\nclass SceneDelegate',method+'\n}\n\nclass SceneDelegate',1)
p.write_text(s)
PY
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -destination 'generic/platform=iOS Simulator' -configuration Debug CODE_SIGNING_ALLOWED=NO ENABLE_DEBUG_DYLIB=NO -derivedDataPath /tmp/notebooks-ios build
sim="$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];print(next(x["udid"] for k,v in reversed(list(d.items())) if k=="com.apple.CoreSimulator.SimRuntime.iOS-26-2" for x in v if x["isAvailable"] and "iPhone" in x["name"]))')"
xcrun simctl boot "$sim" || true
xcrun simctl bootstatus "$sim" -b
app=/tmp/notebooks-ios/Build/Products/Debug-iphonesimulator/App.app
# Simulator-only local ad-hoc signature. An unsigned app has no app-specific
# Keychain access group. No developer signing identity or production profile is
# used here; the separate device Release build remains unsigned.
entitlements="$(mktemp)"
cat > "$entitlements" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>application-identifier</key><string>TESTTEAM01.co.societyofmind.notebooks</string>
<key>com.apple.developer.team-identifier</key><string>TESTTEAM01</string>
<key>keychain-access-groups</key><array><string>TESTTEAM01.co.societyofmind.notebooks</string></array>
</dict></plist>
PLIST
find "$app" -type f -name '*.dylib' -exec codesign --force --sign - --timestamp=none {} \;
if [[ -d "$app/Frameworks" ]]; then
  find "$app/Frameworks" -depth -type d -name '*.framework' -exec codesign --force --sign - --timestamp=none {} \;
fi
codesign --force --sign - --timestamp=none --entitlements "$entitlements" "$app"
codesign --verify --deep --strict "$app"
codesign -d --entitlements :- "$app"
rm -f "$entitlements"
xcrun simctl install "$sim" "$app"
xcrun simctl launch "$sim" co.societyofmind.notebooks --notebooks-ci-smoke
data="$(xcrun simctl get_app_container "$sim" co.societyofmind.notebooks data)"
for _ in $(seq 1 120); do
  if [[ -f "$data/Documents/notebooks-ci-smoke-result.json" ]]; then
    xcrun simctl io "$sim" screenshot /tmp/notebooks-ios-runtime.png || true
    cat "$data/Documents/notebooks-ci-smoke-result.json"
    python3 - "$data/Documents/notebooks-ci-smoke-result.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
assert r.get('ok') and r['result']['platform']=='ios' and r['result']['inkRendered'] and r['result']['pages']==4 and r['result']['pencilHost'] and r['result']['handwriting']['verified'],r
print('PASS native iOS Simulator WebView runtime, Keychain, Pencil host acknowledgement, actual Vision synthetic OCR, notebook persistence, ink rendering, course fixture sync')
PY
    exit 0
  fi
  sleep 1
done
echo "Native iOS smoke timed out"
xcrun simctl io "$sim" screenshot /tmp/notebooks-ios-runtime.png || true
exit 1
