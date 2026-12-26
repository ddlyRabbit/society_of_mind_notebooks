"""Makes the project for the test copy next to the real one, which stays as it is.

The test copy has its own app IDs, so it sits beside the App Store app and never
claims that app's IDs, and its own name. Usage: ios-test-project.py <app id> <more memory: yes|no>
"""
import json, pathlib, plistlib, re, sys
app_id, more = sys.argv[1], sys.argv[2] == 'yes'
assert re.fullmatch(r'co\.societyofmind\.notebooks\.test(\.[a-z0-9]+)?', app_id), app_id
root = pathlib.Path(__file__).resolve().parents[1] / 'ios/App'
text = (root / 'App.xcodeproj/project.pbxproj').read_text()
for old, new, times in [
    ('PRODUCT_BUNDLE_IDENTIFIER = co.societyofmind.notebooks;', f'PRODUCT_BUNDLE_IDENTIFIER = {app_id};', 2),
    ('PRODUCT_BUNDLE_IDENTIFIER = co.societyofmind.notebooks.meeting-status;', f'PRODUCT_BUNDLE_IDENTIFIER = {app_id}.meeting-status;', 2),
    ('INFOPLIST_FILE = App/Info.plist;', 'INFOPLIST_FILE = App/Test-Info.plist;', 2),
    ('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;', 'CODE_SIGN_ENTITLEMENTS = App/Test.entitlements;', 2)]:
    assert text.count(old) == times, (old, text.count(old))
    text = text.replace(old, new)
(root / 'Test.xcodeproj').mkdir(exist_ok=True)
(root / 'Test.xcodeproj/project.pbxproj').write_text(text)
info = plistlib.loads((root / 'App/Info.plist').read_bytes())
info['CFBundleDisplayName'] = 'Notebooks Test'
# Google ties a client to one app ID, so the test copy has a client of its own.
client = json.loads((root.parent / 'google-clients.json').read_text())['test'] or 'REPLACE_IOS_CLIENT_ID.apps.googleusercontent.com'
info['GIDClientID'] = client
for kind in info['CFBundleURLTypes']:
    kind['CFBundleURLSchemes'] = ['com.googleusercontent.apps.' + client.removesuffix('.apps.googleusercontent.com') if s.startswith('com.googleusercontent.apps.') else s for s in kind['CFBundleURLSchemes']]
(root / 'App/Test-Info.plist').write_bytes(plistlib.dumps(info))
key = 'com.apple.developer.kernel.increased-memory-limit'
assert plistlib.loads((root / 'App/App.entitlements').read_bytes()).get(key) is True
(root / 'App/Test.entitlements').write_bytes(plistlib.dumps({key: True} if more else {}))
