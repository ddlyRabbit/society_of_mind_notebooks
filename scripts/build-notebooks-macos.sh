#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || { echo "Apple Silicon macOS build host required" >&2; exit 1; }
mode="${1:-unsigned}"
[[ "$mode" == unsigned || "$mode" == direct || "$mode" == store ]] || exit 2
version="${SOM_MAC_VERSION:-0.1.0}"; build="${SOM_MAC_BUILD:-1}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$build" =~ ^[1-9][0-9]*$ ]] || exit 2
bash scripts/prepare-native-whisper-ios.sh
bash scripts/prepare-native-qwen-apple.sh
[[ -f ios/App/NativeQwen-SPM/SomQwen.xcframework/Info.plist && -f ios/App/NativeQwen-SPM/.source-receipt ]] || { echo "Native Qwen build did not produce verified artifact receipt" >&2; exit 1; }
python3 scripts/prepare-macos-native.py
swift build --package-path macos -c release --arch arm64
out="$PWD/macos/dist"; mkdir -p "$out"
app="$out/Notebooks.app"; rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$app/Contents/Frameworks"
bin="$(swift build --package-path macos -c release --arch arm64 --show-bin-path)"
cp "$bin/NotebooksMac" "$app/Contents/MacOS/"
cp macos/Resources/Info.plist "$app/Contents/Info.plist"
cp ios/App/App/PrivacyInfo.xcprivacy "$app/Contents/Resources/"
/usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $version" "$app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set CFBundleVersion $build" "$app/Contents/Info.plist"
ditto web "$app/Contents/Resources/web"
find "$bin" -maxdepth 1 -name '*.bundle' -type d -exec cp -R {} "$app/Contents/Resources/" \;
python3 - "$app" "$mode" <<'PYCFG'
import os,sys,plistlib,re,pathlib
app=pathlib.Path(sys.argv[1]);p=app/'Contents/Info.plist';info=plistlib.loads(p.read_bytes());schemes=[];info['SOMMacDistribution']=sys.argv[2]
gid=os.environ.get('SOM_MAC_GOOGLE_CLIENT','')
if gid:
 assert re.fullmatch(r'[A-Za-z0-9-]+\.apps\.googleusercontent\.com',gid)
 info['GIDClientID']=gid;schemes.append('.'.join(reversed(gid.split('.'))))
ms=os.environ.get('SOM_MAC_MICROSOFT_CLIENT','')
if ms:
 assert re.fullmatch(r'[A-Fa-f0-9-]{36}',ms)
 info['SOMMacMicrosoftClient']=ms;schemes.append('co.societyofmind.notebooks.mac')
 cfg=app/'Contents/Resources/web/src/config.js';text=cfg.read_text();assert "microsoftClientId: ''" in text
 cfg.write_text(text.replace("microsoftClientId: ''","microsoftClientId: '"+ms+"'").replace("co.societyofmind.notebooks://oauth","co.societyofmind.notebooks.mac://oauth"))
if os.environ.get('SOM_MAC_ACCOUNT_ENABLED')=='true':
 assert sys.argv[2] in ('direct','store'),"Shared account requires signed configured app"
 info['SOMMacSharedAccountEnabled']=True
 if 'co.societyofmind.notebooks.mac' not in schemes: schemes.append('co.societyofmind.notebooks.mac')
if os.environ.get('SOM_MAC_STORE_ENABLED')=='true':
 assert sys.argv[2]=='store' and info.get('SOMMacSharedAccountEnabled') is True,"StoreKit requires registered Mac App Store build and account"
 info['SOMMacStoreEnabled']=True
from urllib.parse import urlparse
for env,key,host in [('SOM_MAC_APP_STORE_URL','SOMMacAppStoreURL','apps.apple.com'),('SOM_MAC_DIRECT_PAGE','SOMMacDirectPage','notebooks.societyofmind.co')]:
 raw=os.environ.get(env,'')
 if raw:
  u=urlparse(raw);assert u.scheme=='https' and u.hostname==host and not u.username and not u.password and not u.port
  info[key]=raw
if schemes:info['CFBundleURLTypes']=[{'CFBundleURLSchemes':schemes}]
p.write_bytes(plistlib.dumps(info))
PYCFG
framework="$(find ios/App/NativeWhisper-SPM/whisper.xcframework -path '*macos*' -name whisper.framework -type d | head -1)"
[[ -n "$framework" ]]
ditto "$framework" "$app/Contents/Frameworks/whisper.framework"
qwen="$(find ios/App/NativeQwen-SPM/SomQwen.xcframework -path '*macos*' -name SomQwen.framework -type d | head -1)"
[[ -n "$qwen" ]]
ditto "$qwen" "$app/Contents/Frameworks/SomQwen.framework"
if ! otool -l "$app/Contents/MacOS/NotebooksMac" | grep -Fq '@executable_path/../Frameworks'; then install_name_tool -add_rpath '@executable_path/../Frameworks' "$app/Contents/MacOS/NotebooksMac"; fi
# ad-hoc local dev build: intentionally not distributable or sandbox evidence.
if [[ "$mode" == unsigned ]]; then
 codesign --force --sign - "$app/Contents/Frameworks/whisper.framework"
 codesign --force --sign - "$app/Contents/Frameworks/SomQwen.framework"
 codesign --force --sign - "$app"
 echo "UNSIGNED-FOR-DISTRIBUTION developer app: $app"; exit 0
fi
# Packaging is never automatic and cannot submit an app to any store.
: "${SOM_MAC_APP_CERT:?Explicit signing certificate required}"
if [[ "$mode" == direct ]]; then
 [[ "$SOM_MAC_APP_CERT" == "Developer ID Application:"* ]] || exit 2
 : "${SOM_MAC_NOTARY_PROFILE:?Explicit existing notarytool keychain profile required}"
 if [[ "${SOM_MAC_ACCOUNT_ENABLED:-}" == true ]]; then
  : "${SOM_MAC_PROVISIONING_PROFILE:?Apple account entitlement requires explicit Developer ID provisioning profile}"
  cp "$SOM_MAC_PROVISIONING_PROFILE" "$app/Contents/embedded.provisionprofile"
 fi
else
 [[ "$SOM_MAC_APP_CERT" == "Apple Distribution:"* || "$SOM_MAC_APP_CERT" == "3rd Party Mac Developer Application:"* ]] || exit 2
 : "${SOM_MAC_INSTALL_CERT:?Mac App Store installer certificate required}"
 : "${SOM_MAC_PROVISIONING_PROFILE:?Explicit Mac distribution provisioning profile required}"
 cp "$SOM_MAC_PROVISIONING_PROFILE" "$app/Contents/embedded.provisionprofile"
fi
codesign --force --timestamp --options runtime --sign "$SOM_MAC_APP_CERT" "$app/Contents/Frameworks/whisper.framework"
codesign --force --timestamp --options runtime --sign "$SOM_MAC_APP_CERT" "$app/Contents/Frameworks/SomQwen.framework"
entitlements="$out/local-sign-entitlements.plist"
cp macos/Resources/Sandbox.entitlements "$entitlements"
if [[ -n "${SOM_MAC_GOOGLE_CLIENT:-}" || "${SOM_MAC_ACCOUNT_ENABLED:-}" == true ]]; then
 : "${SOM_MAC_TEAM_ID:?Google SDK keychain entitlement requires explicit signing team}"
 [[ "$SOM_MAC_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || exit 2
 /usr/libexec/PlistBuddy -c 'Add :keychain-access-groups array' "$entitlements"
 /usr/libexec/PlistBuddy -c "Add :keychain-access-groups:0 string $SOM_MAC_TEAM_ID.co.societyofmind.notebooks.mac" "$entitlements"
fi
if [[ "${SOM_MAC_ACCOUNT_ENABLED:-}" == true ]]; then
 /usr/libexec/PlistBuddy -c 'Add :com.apple.developer.applesignin array' "$entitlements"
 /usr/libexec/PlistBuddy -c 'Add :com.apple.developer.applesignin:0 string Default' "$entitlements"
fi
codesign --force --timestamp --options runtime --entitlements "$entitlements" --sign "$SOM_MAC_APP_CERT" "$app"
codesign --verify --deep --strict --verbose=2 "$app"
if [[ "$mode" == store ]]; then
 productbuild --component "$app" /Applications --sign "$SOM_MAC_INSTALL_CERT" "$out/Notebooks-$version-mac-app-store.pkg"
 echo "Locally signed store package, not submitted; store registration and entitlement validation still required."; exit 0
fi
stage="$(mktemp -d)"; trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/Notebooks.app"; ln -s /Applications "$stage/Applications"
dmg="$out/Notebooks-$version.dmg"; hdiutil create -ov -srcfolder "$stage" -format UDZO -volname "Notebooks" "$dmg"
codesign --force --timestamp --sign "$SOM_MAC_APP_CERT" "$dmg"
xcrun notarytool submit "$dmg" --keychain-profile "$SOM_MAC_NOTARY_PROFILE" --wait
xcrun stapler staple "$dmg"; xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature -v "$dmg"
shasum -a 256 "$dmg"
echo "Notarized local package $dmg. No publication; independent published-byte verification required before web download."
