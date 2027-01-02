#!/usr/bin/env python3
"""Compare the signed direct APK with the Play bundle from the same Gradle run."""
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

ANDROID = '{http://schemas.android.com/apk/res/android}'


def contents(path, prefix):
    result = {}
    with zipfile.ZipFile(path) as archive:
        for entry in archive.infolist():
            if entry.is_dir() or not entry.filename.startswith(prefix):
                continue
            name = entry.filename[len(prefix):]
            if not name.startswith(('assets/public/', 'lib/')):
                continue
            if name in result:
                raise ValueError('Duplicate entry: ' + name)
            with archive.open(entry) as stream:
                result[name] = hashlib.file_digest(stream, 'sha256').hexdigest()
    if 'assets/public/index.html' not in result or not any(n.endswith('.so') for n in result):
        raise ValueError('Missing app assets or native libraries')
    return result


def check(apk, bundle, update, manifest):
    # make-update-manifest.py has already verified the direct channel and signer.
    direct = json.loads(update.read_text())
    with apk.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != direct['sha256']:
            raise ValueError('Update manifest belongs to a different APK')
    play = ET.parse(manifest).getroot()
    for name, attr in [('packageName', 'package'), ('versionCode', ANDROID+'versionCode'),
                       ('versionName', ANDROID+'versionName')]:
        if play.get(attr) != str(direct[name]):
            raise ValueError('Mismatched ' + name)
    sdk = play.find('uses-sdk')
    if sdk is None or int(sdk.get(ANDROID+'targetSdkVersion', '0')) < 36:
        raise ValueError('Unexpected Play target SDK')
    public = contents(apk, '')
    store = contents(bundle, 'base/')
    changed = sorted(n for n in public.keys() | store.keys() if public.get(n) != store.get(n))
    if changed:
        raise ValueError('Different files in APK and AAB: ' + ', '.join(changed[:10]))
    print('PASS', direct['packageName'], direct['versionName'], 'code', direct['versionCode'],
          'with', len(public), 'identical app files and libraries')


if __name__ == '__main__':
    check(*(Path(p) for p in sys.argv[1:]))
