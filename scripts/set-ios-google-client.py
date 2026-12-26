"""Puts the public Google client ID of the iPhone app in Info.plist, in both places."""
import pathlib, re, sys
client = sys.argv[1].strip()
match = re.fullmatch(r'(\d+-[a-z0-9]+)\.apps\.googleusercontent\.com', client)
if not match: raise SystemExit('That is not a Google client ID.')
path = pathlib.Path(__file__).resolve().parents[1] / 'ios/App/App/Info.plist'
text = path.read_text()
for pattern, value in [(r'<string>[\w-]+\.apps\.googleusercontent\.com</string>', f'<string>{client}</string>'),
                       (r'<string>com\.googleusercontent\.apps\.[\w-]+</string>', f'<string>com.googleusercontent.apps.{match[1]}</string>')]:
    text, count = re.subn(pattern, value, text)
    if count != 1: raise SystemExit('Info.plist changed. Look at it by hand.')
path.write_text(text)
print('Set', client)
