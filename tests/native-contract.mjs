import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const android=read('android/app/src/main/java/co/societyofmind/notebooks/WorkspaceNative.java');
const ios=read('ios/App/App/WorkspaceNative.swift');
const manifest=read('android/app/src/main/AndroidManifest.xml');
const config=JSON.parse(read('capacitor.config.json'));
test('Apple and Android bridge methods match public contract',()=>{
 for(const method of ['authorize','googleAuthorize','setSecret','getSecret','deleteSecret','pickFolder','listFolder','readFolder','writeFolder','downloadPdf','sharePdf','openFolderFile','readChunk','createTransfer','writeChunk','releaseTransfer','commitFolderFile','shareTransfer','prepareTransferExport','presentTransferExport','discardTransferExport']){
   assert.match(android,new RegExp('@PluginMethod public void '+method+'\\('));
   assert.match(ios,new RegExp('name: "'+method+'"'));
   assert.match(ios,new RegExp('@objc func '+method+'\\('));
 }
});
test('native URL download does not allow cookies, proxy or plain HTTP',()=>{
 assert.match(android,/cookieJar\(okhttp3.CookieJar.NO_COOKIES\)/);
 assert.match(android,/dns\(this::publicAddresses\)/);
 assert.match(android,/followRedirects\(false\)/);
 assert.match(android,/!u.getProtocol\(\).equals\("https"\)/);
 assert.match(ios,/config.httpCookieStorage = nil/);
 assert.match(ios,/scheme == "https"/);
 assert.match(manifest,/android:usesCleartextTraffic="false"/);
});
test('native storage and authentication security defaults',()=>{
 assert.match(manifest,/android:allowBackup="false"/);
 assert.match(android,/AndroidKeyStore/);
 assert.match(android,/AES\/GCM\/NoPadding/);
 assert.match(ios,/kSecAttrAccessibleWhenUnlockedThisDeviceOnly/);
 assert.match(android,/MAX_TRANSFER = 200 \* 1024 \* 1024/);
 assert.match(ios,/transferLimit = 200 \* 1024 \* 1024/);
 assert.equal(config.plugins.CapacitorHttp.enabled,true);
 assert.equal(config.appId,'co.societyofmind.notebooks');
});

test('native export preparation and presentation are separate, old bypass closed',()=>{
 assert.match(android,/shareTransfer\(PluginCall call\)\{call.reject/);
 assert.match(ios,/shareTransfer\(_ call:CAPPluginCall\)\{call.reject/);
 assert.match(android,/entry.scope.equals\(scope\)/);
 assert.match(ios,/entry.scope==call.getString\("scope"\)/);
 assert.match(android,/invalidatePreparedExports\(\)/);
 assert.match(ios,/willResignActiveNotification/);
});
