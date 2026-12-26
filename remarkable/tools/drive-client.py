"""Prepare Google's sign-in file for the app, or check that a build contains it. Never prints its contents.

drive-client.py OUTPUT              reads the downloaded JSON from the CLIENT environment variable
drive-client.py --inside APP FILE   fails unless FILE was built into APP
"""
import json, os, re, sys

if sys.argv[1] == "--inside":
    if open(sys.argv[3], "rb").read() not in open(sys.argv[2], "rb").read():
        raise SystemExit("The Google sign-in file is missing from the app")
    print("Google sign-in is built in")
else:
    try:
        data = json.loads(os.environ["CLIENT"])
    except ValueError:
        raise SystemExit("GOOGLE_TABLET_CLIENT_JSON is not a JSON file") from None
    data = data.get("installed", data)
    if "web" in data:
        raise SystemExit("That is a web client. Create one of type TVs and Limited Input devices")
    client, secret = data.get("client_id"), data.get("client_secret")
    if not re.fullmatch(r"[0-9]+-[a-z0-9]+[.]apps[.]googleusercontent[.]com", str(client)) or not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", str(secret)):
        raise SystemExit("GOOGLE_TABLET_CLIENT_JSON has no usable client")
    with open(sys.argv[1], "w") as f:
        json.dump({"client_id": client, "client_secret": secret}, f)
    print("Google sign-in file is ready")
