// Release-time verifier only. Never signs, notarizes, installs, launches, or
// publishes an app. Run on macOS after the operator has already approved and
// published a signed/notarized DMG; stdout is public metadata, not credentials.
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream,mkdtempSync,rmSync,readdirSync,statSync,lstatSync,realpathSync} from 'node:fs';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';
import {validatedMacPackage} from '../web/src/macos-download.js';

const BUNDLE='co.societyofmind.notebooks.mac';
const REPO='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/';
const MAX=2*1024*1024*1024;
const ALLOWED_CDN=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com']);
const command=(file,args)=>execFileSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:120000});
function output(file,args){
  // codesign details and spctl assessment commonly use stderr, retain both
  // without printing credentials or dynamic CDN query URLs to stdout.
  const result=execFileSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:120000});
  return result.trim();
}
async function digestStream(stream,expectedSize){
  const hash=createHash('sha256');let bytes=0;
  for await(const part of stream){bytes+=part.length;if(bytes>expectedSize||bytes>MAX)throw Error('Artifact exceeds verified size');hash.update(part);}
  if(bytes!==expectedSize)throw Error('Artifact byte count differs from local verified package');
  return hash.digest('hex');
}
export async function verifyPublishedArtifact(url,expectedSize,expectedDigest,fetcher=fetch){
  let target=new URL(url);
  const initial=target.href;
  if(!initial.startsWith(REPO)||!/^notebooks-macos-(\d+\.\d+\.\d+)\/Notebooks-\1\.dmg$/.test(initial.slice(REPO.length))||target.protocol!=='https:'||target.port||target.username||target.password||target.search||target.hash||
     !Number.isSafeInteger(expectedSize)||expectedSize<1024||expectedSize>MAX||!/^[a-f0-9]{64}$/.test(expectedDigest))throw Error('Invalid published release verification input');
  for(let attempt=0;attempt<5;attempt++){
    if(target.protocol!=='https:'||target.port||target.username||target.password||
       (target.href!==initial&&!ALLOWED_CDN.has(target.hostname)))throw Error('Unapproved release download redirect');
    const res=await fetcher(target.href,{method:'GET',credentials:'omit',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(600000)});
    if([301,302,303,307,308].includes(res.status)){
      const location=res.headers.get('location');await res.body?.cancel();
      if(!location)throw Error('Missing release download redirect');
      target=new URL(location,target);continue;
    }
    if(res.status!==200||!res.body){await res.body?.cancel();throw Error('Published release artifact is not available');}
    const announced=res.headers.get('content-length');
    if(announced!==null&&Number(announced)!==expectedSize){await res.body.cancel();throw Error('Published release size differs from local package');}
    const digest=await digestStream(res.body,expectedSize);
    if(digest!==expectedDigest)throw Error('Published release checksum does not match the signed local package');
    return true;
  }
  throw Error('Too many release artifact redirects');
}
async function main(){
  if(process.platform!=='darwin')throw Error('macOS is required for real Developer ID, stapler and Gatekeeper verification');
  const [arg,teamId,...extra]=process.argv.slice(2);
  if(!arg||extra.length||!/^[A-Z0-9]{10}$/.test(teamId||''))throw Error('Usage: node scripts/verify-macos-download.mjs /path/Notebooks-X.Y.Z.dmg EXPECTED_TEAM_ID');
  const artifact=realpathSync(arg),artifactName=basename(artifact);
  const version=/^Notebooks-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))\.dmg$/.exec(artifactName)?.[1];
  if(!version)throw Error('Unexpected immutable DMG release filename');
  const st=lstatSync(artifact);if(!st.isFile()||st.size<1024||st.size>MAX)throw Error('Invalid release artifact');
  const sizeBytes=st.size;
  const sha256=await digestStream(createReadStream(artifact),sizeBytes);
  command('/usr/bin/hdiutil',['verify',artifact]);
  command('/usr/bin/codesign',['--verify','--strict','--verbose=2',artifact]);
  command('/usr/bin/xcrun',['stapler','validate',artifact]);
  // spctl and codesign emit diagnostics on stderr. Capture and require the
  // expected notarized Developer ID, not simply an exit code.
  const capture=(file,args)=>{
    // No shell interpolation; local paths are passed as distinct arguments.
    const res=spawnSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:120000});
    if(!res||res.status!==0)throw Error('Release verification command failed: '+basename(file));
    return String(res.stdout||'')+'\n'+String(res.stderr||'');
  };
  const gate=capture('/usr/sbin/spctl',['--status']);
  if(!/assessments enabled/i.test(gate))throw Error('Gatekeeper assessments must be enabled');
  const signedImage=capture('/usr/bin/codesign',['-d','--verbose=4',artifact]);
  if(!signedImage.split(/\r?\n/).includes('TeamIdentifier='+teamId)||!/Authority=Developer ID Application:/i.test(signedImage))throw Error('Disk image signer Team ID or Developer ID mismatch');
  const imageGate=capture('/usr/sbin/spctl',['--assess','--type','open','--context','context:primary-signature','-vv',artifact]);
  if(!/accepted/i.test(imageGate)||!/Notarized Developer ID/i.test(imageGate))throw Error('Disk image does not pass notarized Gatekeeper assessment');
  const mount=mkdtempSync(join(tmpdir(),'som-verify-mac-'));
  let mounted=false,build;
  try{
    command('/usr/bin/hdiutil',['attach','-readonly','-nobrowse','-noautoopen','-mountpoint',mount,artifact]);mounted=true;
    const apps=readdirSync(mount).filter(n=>n.endsWith('.app')&&lstatSync(join(mount,n)).isDirectory());
    if(apps.length!==1)throw Error('DMG must contain exactly one application');
    const app=join(mount,apps[0]),plist=join(app,'Contents','Info.plist');
    const field=key=>output('/usr/libexec/PlistBuddy',['-c','Print :'+key,plist]);
    if(field('CFBundleIdentifier')!==BUNDLE||field('CFBundleShortVersionString')!==version)throw Error('Bundle identity or version mismatch');
    build=Number(field('CFBundleVersion'));if(!Number.isSafeInteger(build)||build<1)throw Error('Unexpected Mac build number');
    const executable=field('CFBundleExecutable');if(!/^[A-Za-z0-9_. -]+$/.test(executable)||executable==='.'||executable==='..')throw Error('Invalid bundle executable');
    if(output('/usr/bin/lipo',['-archs',join(app,'Contents','MacOS',executable)])!=='arm64')throw Error('Expected exact arm64 binary');
    command('/usr/bin/codesign',['--verify','--deep','--strict','--verbose=2',app]);
    const signer=capture('/usr/bin/codesign',['-d','--verbose=4',app]);
    if(!signer.split(/\r?\n/).includes('TeamIdentifier='+teamId)||!/Authority=Developer ID Application:/i.test(signer)||!signer.split(/\r?\n/).includes('Identifier='+BUNDLE))throw Error('Application signature or Team ID mismatch');
    const appGate=capture('/usr/sbin/spctl',['--assess','--type','execute','-vv',app]);
    if(!/accepted/i.test(appGate)||!/Notarized Developer ID/i.test(appGate))throw Error('Application does not pass notarized Gatekeeper assessment');
  }finally{
    if(mounted){command('/usr/bin/hdiutil',['detach',mount]);mounted=false;}
    if(!mounted)rmSync(mount,{recursive:true,force:true});
  }
  if(statSync(artifact).size!==sizeBytes||await digestStream(createReadStream(artifact),sizeBytes)!==sha256)throw Error('Local artifact changed during validation');
  const url=REPO+'notebooks-macos-'+version+'/'+artifactName;
  await verifyPublishedArtifact(url,sizeBytes,sha256);
  const metadata={platform:'macos',version,build,architecture:'arm64',bundleId:BUNDLE,teamId,artifactName,url,sizeBytes,sha256,verifiedAt:new Date().toISOString(),
    verification:{signature:'verified',notarization:'stapled',gatekeeper:'accepted',publishedBytes:'verified'}};
  if(!validatedMacPackage(metadata,teamId))throw Error('Release metadata rejected by the homepage policy');
  console.log(JSON.stringify(metadata,null,2));
}
import {pathToFileURL} from 'node:url';
if(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1});
