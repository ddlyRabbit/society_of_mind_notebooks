import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {isMacBrowser,validatedMacPackage,validatedMacStore} from '../web/src/macos-download.js';
import {macOSReleaseConfig} from '../web/src/macos-release-config.js';
import {verifyPublishedArtifact} from '../scripts/verify-macos-download.mjs';
const team='ABCDE12345',url='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-macos-1.2.3/Notebooks-1.2.3.dmg';
const fixture={platform:'macos',version:'1.2.3',build:123,architecture:'arm64',bundleId:'co.societyofmind.notebooks.mac',teamId:team,artifactName:'Notebooks-1.2.3.dmg',url,sizeBytes:2048,sha256:'a'.repeat(64),verifiedAt:'2026-12-25T10:00:00Z',verification:{signature:'verified',notarization:'stapled',gatekeeper:'accepted',publishedBytes:'verified'}};
test('default is closed; only exact verified arm64 bundle, version/tag/asset and configured Team are accepted',()=>{
 assert.equal(validatedMacPackage(macOSReleaseConfig.direct,macOSReleaseConfig.expectedTeamId),null);
 assert.equal(validatedMacStore(macOSReleaseConfig.appStore),null);
 assert.equal(validatedMacPackage(fixture,team).url,url);
 for(const changed of [{url:url+'?token=secret'},{url:url.replace('github.com','github.com.evil.example')},{url:url.replace('ddlyRabbit','other')},{url:url.replace('1.2.3/','1.2.4/')},{artifactName:'Other.dmg'},{bundleId:'co.societyofmind.notebooks'},{architecture:'x86_64'},{version:'1.2.3-beta'},{build:0},{sizeBytes:1},{sha256:'x'},{teamId:'ZZZZZ12345'},{verification:{...fixture.verification,publishedBytes:'unverified'}},{verification:{...fixture.verification,notarization:'unverified'}},{verification:{...fixture.verification,gatekeeper:'denied'}}])
  assert.equal(validatedMacPackage({...fixture,...changed},team),null,JSON.stringify(changed));
 assert.equal(validatedMacPackage(fixture,''),null);
});
test('only verified public official App Store listing for exact Mac bundle',()=>{
 const store={platform:'macos',bundleId:fixture.bundleId,verifiedPublic:true,verifiedAt:fixture.verifiedAt,url:'https://apps.apple.com/us/app/notebooks-fixture/id1234567890'};
 assert.ok(validatedMacStore(store));assert.equal(validatedMacStore({...store,verifiedPublic:false}),null);
 for(const url of ['https://apps.apple.com.evil.test/app/id1234567890','http://apps.apple.com/app/id1234567890','https://apps.apple.com/account/subscriptions','https://apps.apple.com/app/id1234567890?token=x','https://x@apps.apple.com/app/id1234567890'])assert.equal(validatedMacStore({...store,url}),null);
});
test('platform eligibility excludes iPad desktop mode, mobile, Linux and Windows',()=>{
 for(const n of [{platform:'MacIntel',maxTouchPoints:0,userAgent:'Macintosh'},{userAgentData:{platform:'macOS'},userAgent:'Chrome',maxTouchPoints:0}, {userAgent:'Mozilla Macintosh; Intel Mac OS X 14_2'}])assert.equal(isMacBrowser(n),true);
 for(const n of [{platform:'MacIntel',maxTouchPoints:5,userAgent:'Macintosh'},{platform:'MacIntel',userAgent:'iPad'},{userAgentData:{platform:'Windows'},userAgent:'Macintosh; Intel Mac OS X 14_2'},{platform:'Win32'},{platform:'Linux x86_64'},{platform:'Linux arm',userAgent:'Android'},{platform:'iPhone'}])assert.equal(isMacBrowser(n),false);
});
test('release verifier checks actual streamed size/digest and only trusted GitHub CDN redirect',async()=>{
 const bytes=Uint8Array.from({length:2048},(_,i)=>i%251),sha=createHash('sha256').update(bytes).digest('hex'),calls=[];
 const loader=async(target,opts)=>{calls.push(target);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'manual');
  return target===url?new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/fixture?signature=synthetic'}}):new Response(bytes,{headers:{'content-length':'2048'}});};
 assert.equal(await verifyPublishedArtifact(url,2048,sha,loader),true);
 assert.deepEqual(calls,[url,'https://release-assets.githubusercontent.com/fixture?signature=synthetic']);
 await assert.rejects(()=>verifyPublishedArtifact(url,2048,sha,async()=>new Response(null,{status:302,headers:{location:'https://evil.example/fixture'}})),/Unapproved/);
 await assert.rejects(()=>verifyPublishedArtifact(url,2048,'f'.repeat(64),loader),/checksum/);
 await assert.rejects(()=>verifyPublishedArtifact(url,2048,sha,async()=>new Response(bytes.slice(0,500))),/byte count/);
 await assert.rejects(()=>verifyPublishedArtifact(url.replace('1.2.3/','1.2.4/'),2048,sha,loader),/Invalid/);
});
