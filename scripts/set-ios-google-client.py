"""Puts the public Google client IDs in the iPhone app and in its test copy.

Usage: set-ios-google-client.py app <client id>   or   set-ios-google-client.py test <client id>
"""
import json, pathlib, re, sys
which, client = sys.argv[1], sys.argv[2].strip()
match = re.fullmatch(r'(\d+-[a-z0-9]+)\.apps\.googleusercontent\.com', client)
if which not in ('app', 'test') or not match: raise SystemExit('Say app or test, then a Google client ID.')
ios = pathlib.Path(__file__).resolve().parents[1] / 'ios'
kept = json.loads((ios / 'google-clients.json').read_text())
if client in [v for k, v in kept.items() if k != which]: raise SystemExit('The app and its test copy need different clients.')
kept[which] = client
(ios / 'google-clients.json').write_text(json.dumps(kept, indent=2) + '\n')
if which == 'app':
    path = ios / 'App/App/Info.plist'
    text = path.read_text()
    for pattern, value in [(r'<string>[\w-]+\.apps\.googleusercontent\.com</string>', f'<string>{client}</string>'),
                           (r'<string>com\.googleusercontent\.apps\.[\w-]+</string>', f'<string>com.googleusercontent.apps.{match[1]}</string>')]:
        text, count = re.subn(pattern, value, text)
        if count != 1: raise SystemExit('Info.plist changed. Look at it by hand.')
    path.write_text(text)
print('Set', which, client)
