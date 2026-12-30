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
    ('PRODUCT_BUNDLE_IDENTIFIER = co.societyofmind.notebooks.share;', f'PRODUCT_BUNDLE_IDENTIFIER = {app_id}.share;', 2),
    ('INFOPLIST_FILE = ShareLink/Info.plist;', 'INFOPLIST_FILE = ShareLink/Test-Info.plist;', 2),
    ('CODE_SIGN_ENTITLEMENTS = ShareLink/ShareLink.entitlements;', 'CODE_SIGN_ENTITLEMENTS = ShareLink/Test.entitlements;', 2),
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
share = plistlib.loads((root / 'ShareLink/Info.plist').read_bytes())
share['CFBundleDisplayName'] = 'Notebooks Test'
(root / 'ShareLink/Test-Info.plist').write_bytes(plistlib.dumps(share))
# The group is how the Share menu's part hands a link to the app. A free account may have one.
key, groups = 'com.apple.developer.kernel.increased-memory-limit', 'com.apple.security.application-groups'
real, own = {key: True, groups: ['group.co.societyofmind.notebooks']}, {groups: ['group.' + app_id]}
assert plistlib.loads((root / 'App/App.entitlements').read_bytes()) == real
assert plistlib.loads((root / 'ShareLink/ShareLink.entitlements').read_bytes()) == {groups: real[groups]}
(root / 'App/Test.entitlements').write_bytes(plistlib.dumps({key: True, **own} if more else own))
(root / 'ShareLink/Test.entitlements').write_bytes(plistlib.dumps(own))
