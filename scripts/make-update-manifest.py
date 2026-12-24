#!/usr/bin/env python3
"""Prepare a direct-channel update manifest from an already-signed release APK.

Does NOT sign, upload or publish anything. Explicit expected release certificate
is required; no secret is stored or copied into an app.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit

PACKAGE = "co.societyofmind.notebooks"
MAX_BYTES = 200 * 1024 * 1024

def origin(raw):
    u = urlsplit(raw)
    if u.scheme != "https" or not u.hostname or u.username is not None or u.password is not None or u.query or u.fragment or u.port not in (None,443):
        raise ValueError("Expected a public HTTPS address with no credentials, query or fragment")
    return u.hostname.lower()

def parse_signed_badging(badging, permissions, cert_output, expected):
    package = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'", badging, re.M)
    if not package or package[1] != PACKAGE:
        raise ValueError("Wrong APK application ID")
    code = int(package[2])
    name = package[3]
    if not 0 < code <= 2100000000 or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+",name) or len(name)>64:
        raise ValueError("Invalid stable APK version")
    if not re.search(r"^uses-permission: name='android\.permission\.REQUEST_INSTALL_PACKAGES'",permissions,re.M):
        raise ValueError("Not a direct-channel APK")
    signers = set(re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9A-Fa-f]+)$",cert_output,re.M))
    if not re.fullmatch(r"[0-9A-Fa-f]{64}",expected) or len(signers)!=1 or {s.lower() for s in signers}!={expected.lower()}:
        raise ValueError("APK signer does not match expected release certificate")
    if re.search(r"^Signer #\d+ certificate DN: .*CN=Android Debug",cert_output,re.M):
        raise ValueError("Debug signer may not be published")
    return code,name

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("apk", type=Path)
    p.add_argument("--manifest-url",required=True)
    p.add_argument("--apk-url",required=True)
    p.add_argument("--signer-sha256",required=True,help="Expected public certificate fingerprint, not signing key")
    p.add_argument("--notes",default="")
    p.add_argument("--apksigner",default="apksigner")
    p.add_argument("--aapt",default="aapt")
    args=p.parse_args()
    if origin(args.manifest_url)!=origin(args.apk_url):
        raise ValueError("APK and manifest must use the same HTTPS origin")
    if len(args.notes)>4000:raise ValueError("Release notes too long")
    size=args.apk.stat().st_size
    if not 0<size<=MAX_BYTES:raise ValueError("APK exceeds app limits")
    flags=subprocess.check_output([args.apksigner,"verify","--print-certs","--verbose",str(args.apk)],text=True)
    badging=subprocess.check_output([args.aapt,"dump","badging",str(args.apk)],text=True)
    permissions=subprocess.check_output([args.aapt,"dump","permissions",str(args.apk)],text=True)
    code,name=parse_signed_badging(badging,permissions,flags,args.signer_sha256)
    with args.apk.open("rb") as f:
        digest=hashlib.file_digest(f,"sha256").hexdigest()
    manifest={"schema":1,"packageName":PACKAGE,"versionCode":code,"versionName":name,
              "size":size,"sha256":digest,"apkUrl":args.apk_url,"notes":args.notes}
    print(json.dumps(manifest,ensure_ascii=True,separators=(",",":")))

if __name__=="__main__":
    main()
