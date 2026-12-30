#!/usr/bin/env bash
# The shared journey on the iPhone and iPad app in the Simulator. For a throwaway
# Mac checkout only: it adds a test hook to the app's source before building.
set -euo pipefail
cd "$(dirname "$0")/.."; src=ios/App/App/SceneDelegate.swift app=/tmp/notebooks-ios/Build/Products/Debug-iphonesimulator/App.app
python3 - "$src" <<'PY'
import sys
p=sys.argv[1];s=open(p).read();mark='        bridge?.registerPluginInstance(GemmaNative())\n'
assert s.count(mark)==1
s=s.replace(mark,mark+'        #if DEBUG && targetEnvironment(simulator)\n        answerJourney()\n        #endif\n')
s+='''
#if DEBUG && targetEnvironment(simulator)
import WebKit
extension NotebooksBridgeViewController {
    func answerJourney() {
        let folder = URL(fileURLWithPath: "/tmp/notebooks-journey"), ask = folder.appendingPathComponent("ask.json")
        Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            guard let web = self?.webView, let data = try? Data(contentsOf: ask), let q = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let id = q["id"] as? Int, let js = q["js"] as? String, let arg = q["arg"] as? String else { return }
            try? FileManager.default.removeItem(at: ask)
            let body = "const f=async function(arg){" + js + "};const v=await f(JSON.parse(a));return v===undefined?'':JSON.stringify(v);"
            web.callAsyncJavaScript(body, arguments: ["a": arg], in: nil, in: .page) { result in
                var out: [String: Any] = [:]
                switch result {
                case .success(let value): out["value"] = value as? String ?? ""
                case .failure(let error): out["error"] = ((error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String) ?? String(describing: error)
                }
                let to = folder.appendingPathComponent("answer-" + String(id) + ".json"), part = folder.appendingPathComponent("answer-" + String(id) + ".tmp")
                if let data = try? JSONSerialization.data(withJSONObject: out) { try? data.write(to: part); try? FileManager.default.moveItem(at: part, to: to) }
            }
        }
    }
}
#endif
'''
open(p,'w').write(s)
PY
grep -n 'answer-' "$src"
# The Simulator opens the app only when it and everything in it is signed, and the
# keychain wants an identity; neither is used on a device.
cat > ios/App/App/CISimulator.entitlements <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>application-identifier</key><string>TESTTEAM01.co.societyofmind.notebooks</string><key>keychain-access-groups</key><array><string>TESTTEAM01.co.societyofmind.notebooks</string></array><key>com.apple.security.application-groups</key><array><string>group.co.societyofmind.notebooks</string></array></dict></plist>
PLIST
python3 - <<'PY'
p='ios/App/App.xcodeproj/project.pbxproj';s=open(p).read()
head,rest=s.split('504EC3171FED79650016851F /* Debug */ = {',1);end=rest.index('name = Debug;');debug=rest[:end]
for a,b in [('CODE_SIGN_STYLE = Automatic;','CODE_SIGN_STYLE = Manual;'),('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;','CODE_SIGN_ENTITLEMENTS = App/CISimulator.entitlements;')]:
    assert debug.count(a)==1,a;debug=debug.replace(a,b)
open(p,'w').write(head+'504EC3171FED79650016851F /* Debug */ = {'+debug+rest[end:])
PY
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -destination 'generic/platform=iOS Simulator' -configuration Debug CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=YES CODE_SIGN_IDENTITY=- ENABLE_DEBUG_DYLIB=NO EXCLUDED_ARCHS=x86_64 -derivedDataPath /tmp/notebooks-ios build
codesign --verify --deep --strict "$app"
