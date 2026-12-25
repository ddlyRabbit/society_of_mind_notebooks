import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDirectDownload,validateIOSListing} from '../web/src/platform-downloads.js';
const base='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/';
const common={channel:'direct',appId:'co.societyofmind.notebooks',version:'1.2.3',build:12,sizeBytes:10*1024**2,sha256:'a'.repeat(64),verifiedAt:'2026-12-25T12:00:00Z',signerFingerprint:'b'.repeat(64)};
const proofs={authenticode:'verified',manifestSignature:'verified',packageIdentity:'verified',publishedBytes:'verified',signature:'verified'};
for(const [platform,architecture,artifactName] of [['windows','x64','Notebooks-1.2.3-windows-x64.exe'],['linux','amd64','Notebooks-1.2.3-ubuntu-amd64.deb'],['android','universal','Notebooks-1.2.3.apk']]){
  test(platform+' exact verified metadata and fail-closed alternatives',()=>{
    const data={...common,platform,architecture,artifactName,url:base+'notebooks-'+platform+'-1.2.3/'+artifactName,verification:proofs};
    assert.equal(validateDirectDownload(platform,data,common.signerFingerprint).url,data.url);
    for(const bad of [{...data,url:data.url+'?token=x'},{...data,url:data.url.replace('github.com','example.com')},{...data,channel:'debug'},{...data,architecture:'unknown'},{...data,appId:'different.app'},{...data,signerFingerprint:'c'.repeat(64)},{...data,sha256:'none'},{...data,verification:{}},{...data,verifiedAt:'bad'}])assert.equal(validateDirectDownload(platform,bad,common.signerFingerprint),null);
    assert.equal(validateDirectDownload(platform,data,null),null);
    assert.equal(validateDirectDownload(platform,null,common.signerFingerprint),null);
  });
}
test('iOS direct or private invite not public',()=>{
 const listing={platform:'ios',bundleId:'co.societyofmind.notebooks',verifiedPublic:true,verifiedAt:'2026-12-25T12:00:00Z'};
 assert.equal(validateIOSListing({...listing,channel:'app-store',url:'https://apps.apple.com/in/app/notebooks/id123456789'}).label,'App Store');
 assert.equal(validateIOSListing({...listing,channel:'testflight',url:'https://testflight.apple.com/join/ABCDEFGH',verifiedAccess:true}).label,'Public TestFlight beta');
 for(const x of [{channel:'testflight',url:'https://testflight.apple.com/join/ABCDEFGH'},{channel:'app-store',url:'https://apps.apple.com/in/app/notebooks/id123456789?token=x'},{channel:'ipa',url:base+'private/file.ipa'},{channel:'app-store',url:'https://example.com/app/id123456789'}])assert.equal(validateIOSListing({...listing,...x}),null);
});
