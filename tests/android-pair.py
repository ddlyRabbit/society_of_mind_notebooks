"""Offline checks for the release pairing gate."""
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
from zipfile import ZipFile

check = runpy.run_path(str(Path(__file__).resolve().parents[1]/'scripts/check-android-pair.py'))['check']


class Pair(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.apk, self.aab, self.update, self.play = [Path(temp.name)/name for name in
                                                   ('direct.apk', 'play.aab', 'update.json', 'play.xml')]
        self.files = {'assets/public/index.html': b'web', 'lib/arm64-v8a/libsample.so': b'library'}
        self.pack(self.apk, '', self.files)
        self.pack(self.aab, 'base/', self.files)
        self.update.write_text(json.dumps(dict(packageName='co.societyofmind.notebooks',
                                    versionCode=14, versionName='1.0.12',
                                    sha256=hashlib.sha256(self.apk.read_bytes()).hexdigest())))
        self.play.write_text('<manifest xmlns:android="http://schemas.android.com/apk/res/android" '
                             'package="co.societyofmind.notebooks" android:versionCode="14" '
                             'android:versionName="1.0.12"><uses-sdk android:targetSdkVersion="36"/></manifest>')

    def pack(self, path, prefix, files):
        with ZipFile(path, 'w') as z:
            for name, data in files.items():
                z.writestr(prefix+name, data)
            z.writestr(prefix+'classes.dex', b'Play updater' if prefix else b'GitHub updater')

    def verify(self):
        check(self.apk, self.aab, self.update, self.play)

    def test_pair(self):
        self.verify()

    def test_wrong_version(self):
        self.play.write_text(self.play.read_text().replace('"14"', '"15"'))
        with self.assertRaisesRegex(ValueError, 'versionCode'):
            self.verify()

    def test_changed_build(self):
        for name in self.files:
            self.pack(self.aab, 'base/', {**self.files, name: b'other'})
            with self.assertRaisesRegex(ValueError, 'Different files'):
                self.verify()

    def test_unrelated_update(self):
        self.apk.write_bytes(b'other')
        with self.assertRaisesRegex(ValueError, 'different APK'):
            self.verify()


if __name__ == '__main__':
    unittest.main()
