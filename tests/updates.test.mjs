import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createUpdateClient,updateActions,updateMessage,isUpdateAvailable} from '../web/src/updates.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('web and iOS do not offer direct executable downloads',async()=>{
 const browser=createUpdateClient(null);
 assert.equal((await browser.check()).status,'web');
 assert.equal(browser.install,undefined);
 const calls=[];
 const ios=createUpdateClient({getPlatform:()=> 'ios',Plugins:{WorkspaceNative:{updateInfo:async()=>({channel:'appstore',status:'store'}),openAppStore:async()=>calls.push('store')}}});
 assert.deepEqual(updateActions(await ios.check()),['store']);await ios.store();
 assert.deepEqual(calls,['store']);assert.equal(ios.download,undefined);assert.equal(ios.install,undefined);
});
test('Play update is handled by Play, with explicit install and store fallback',async()=>{
 const calls=[];
 const client=createUpdateClient({getPlatform:()=> 'android',Plugins:{UpdateNative:{
 check:async()=>({channel:'play',status:'available',versionCode:3}),install:async()=>{calls.push('install');return {channel:'play',status:'store'}},openStore:async()=>calls.push('store')}}});
 assert.deepEqual(updateActions(await client.check()),['install','store']);assert.deepEqual(calls,[]);
 assert.deepEqual(updateActions(await client.install()),['store']);await client.store();assert.deepEqual(calls,['install','store']);
});
test('a Mac hears about a new version and gets it from the website',async()=>{
 const calls=[];const client=createUpdateClient({getPlatform:()=>'macos',Plugins:{DesktopUpdateNative:{check:async()=>({channel:'mac-direct',status:'available',version:'1.0.8'}),open:async()=>{calls.push('open');return {channel:'mac-direct',status:'storeOpened'};}}}});
 const s=await client.check();assert.ok(isUpdateAvailable(s));assert.match(updateMessage(s),/from the website/);assert.deepEqual(updateActions(s),['store']);assert.match(updateMessage(await client.store()),/browser/);assert.deepEqual(calls,['open']);assert.equal(client.install,undefined);assert.equal(client.watch,true);
 assert.deepEqual(updateActions({channel:'mac-direct',status:'current'}),[]);
 // Ubuntu too, unless the site was added there as a source of software.
 const u={channel:'ubuntu-direct',status:'available',version:'1.0.10'};assert.match(updateMessage(u),/from the website and open it/);assert.deepEqual(updateActions(u),['store']);
 const own={channel:'ubuntu-source',status:'store'};assert.ok(!isUpdateAvailable(own));assert.match(updateMessage(own),/Ubuntu keeps this app up to date/);assert.deepEqual(updateActions(own),[]);
});
test('direct update separates check, verified download, permission and installation',async()=>{
 const calls=[];
 const client=createUpdateClient({getPlatform:()=> 'android',Plugins:{UpdateNative:{
 check:async()=>({channel:'direct',status:'available',version:'1.0.1'}),download:async()=>{calls.push('download');return {channel:'direct',status:'ready'}},install:async()=>{calls.push('install');return {channel:'direct',status:'permissionRequired'}}}}});
 const initial=await client.check();assert.ok(isUpdateAvailable(initial));assert.deepEqual(updateActions(initial),['download']);assert.deepEqual(calls,[]);
 assert.deepEqual(updateActions(await client.download()),['install']);const perm=await client.install();
 assert.match(updateMessage(perm),/permission/i);assert.deepEqual(updateActions(perm),['install']);assert.deepEqual(calls,['download','install']);
 assert.deepEqual(updateActions({channel:'direct',status:'unconfigured'}),[]);assert.deepEqual(updateActions({channel:'direct',status:'current'}),[]);
});
test('Android source channels isolate the installer permission and private update cache',()=>{
 const standard=read('android/app/src/main/AndroidManifest.xml');const direct=read('android/app/src/sideload/AndroidManifest.xml');
 assert.doesNotMatch(standard,/REQUEST_INSTALL_PACKAGES|\.updates/);
 assert.match(direct,/REQUEST_INSTALL_PACKAGES/);assert.match(direct,/UpdateFileProvider/);assert.match(direct,/android:exported="false"/);
 const gradle=read('android/app/build.gradle');
 assert.match(gradle,/sideload\s*\{[\s\S]*matchingFallbacks/);assert.match(gradle,/debug\.java\.srcDir 'src\/storeUpdate\/java'/);assert.match(gradle,/release\.java\.srcDir 'src\/storeUpdate\/java'/);
 const play=read('android/app/src/storeUpdate/java/co/societyofmind/notebooks/UpdateNative.java');
 assert.match(play,/AppUpdateManagerFactory/);assert.match(play,/startUpdateFlowForResult/);assert.doesNotMatch(play,/package-archive|FileProvider|UPDATE_MANIFEST_URL/);
 const installer=read('android/app/src/sideload/java/co/societyofmind/notebooks/UpdateNative.java');
 for(const marker of [/followRedirects\(false\)/,/followSslRedirects\(false\)/,/CookieJar\.NO_COOKIES/,/githubCdn/,/ddlyRabbit\/society_of_mind_notebooks/,/browser_download_url/,/Manifest does not match the published release/,/release-assets\.githubusercontent\.com/,/objects\.githubusercontent\.com/,/hop<=3/,/release\.hash\.equals\(sha256\(file\)\)/,/current\.equals\(signers\(candidate\)\)/,/release\.versionCode > version\(local\)/,/candidate\.packageName\.equals\(local\.packageName\)/,/count > candidate\.size/,/canRequestPackageInstalls\(\)/,/FLAG_GRANT_READ_URI_PERMISSION/]) assert.match(installer,marker);
 const ios=read('ios/App/App/WorkspaceNative.swift');assert.match(ios,/https:\/\/apps\.apple\.com\/app\/id/);assert.match(ios,/appStoreIdentifier/);
});
