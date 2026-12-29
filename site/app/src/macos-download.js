import {macOSReleaseConfig} from './macos-release-config.js';
const REPO='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/';
const VERSION=/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const ARCH=new Set(['arm64']);
const SHA=/^[a-f0-9]{64}$/;
const validBundle=id=>id==='co.societyofmind.notebooks.mac';
const date=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT/.test(value)&&Number.isFinite(Date.parse(value));
export function isMacBrowser(n=globalThis.navigator){
  if(!n)return false;
  const ua=String(n.userAgent||''),platform=String(n.userAgentData?.platform||n.platform||'');
  if(/iPad|iPhone|iPod|Android/i.test(ua)||(/Mac/i.test(platform)&&Number(n.maxTouchPoints)>1))return false;
  return platform?/^Mac(?:intosh|Intel|PPC|OS)?$/i.test(platform):/Macintosh; Intel Mac OS X/.test(ua);
}
export function validatedMacPackage(release,expectedTeamId){
  if(!release||release.platform!=='macos'||!VERSION.test(release.version||'')||!ARCH.has(release.architecture)||
     !validBundle(release.bundleId)||!/^([A-Z0-9]{10})$/.test(expectedTeamId||'')||release.teamId!==expectedTeamId||!Number.isSafeInteger(release.build)||release.build<1||!SHA.test(release.sha256||'')||!Number.isSafeInteger(release.sizeBytes)||release.sizeBytes<1024||
     release.sizeBytes>2*1024*1024*1024||!date(release.verifiedAt))return null;
  const proof=release.verification;
  if(proof?.signature!=='verified'||proof.notarization!=='stapled'||proof.gatekeeper!=='accepted'||proof.publishedBytes!=='verified')return null;
  // Exact first-party GitHub release and deterministic artifact name. No
  // arbitrary hosts, tokens, query/fragment credentials, editable tag links,
  // or external release mirror can become a homepage download.
  const name=String(release.artifactName||'');
  if(name!=='Notebooks-'+release.version+'.dmg')return null;
  const expected=REPO+'notebooks-macos-'+release.version+'/'+name;
  if(release.url!==expected)return null;
  return Object.freeze({url:expected,version:release.version,architecture:release.architecture,sha256:release.sha256,
    artifactName:name,sizeBytes:release.sizeBytes,verifiedAt:release.verifiedAt,bundleId:release.bundleId,build:release.build,teamId:release.teamId});
}
export function validatedMacStore(listing){
  if(listing?.platform!=='macos'||listing.verifiedPublic!==true||!date(listing.verifiedAt)||!validBundle(listing.bundleId))return null;
  try{
    const u=new URL(listing.url);if(u.protocol!=='https:'||u.hostname!=='apps.apple.com'||u.port||u.username||u.password||u.search||u.hash||
      !/^\/(?:[a-z]{2}\/)?app\/(?:[A-Za-z0-9%._-]+\/)?id[0-9]{5,20}\/?$/.test(u.pathname))return null;
    return Object.freeze({url:u.href,bundleId:listing.bundleId,verifiedAt:listing.verifiedAt});
  }catch{return null}
}
const label={arm64:'Apple silicon only (Intel Macs can use the web app)'};
function element(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function external(text,url){
  const a=element('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
export function mountMacDownload(button,{config=macOSReleaseConfig,navigatorObj=globalThis.navigator}={}){
  if(!button)return false;
  const direct=validatedMacPackage(config?.direct,config?.expectedTeamId),store=validatedMacStore(config?.appStore);
  if(!isMacBrowser(navigatorObj)||(!direct&&!store)){button.hidden=true;return false;}
  button.hidden=false;
  button.addEventListener('click',()=>{
    const d=element('dialog');d.className='pwa-install-help mac-download-help';d.setAttribute('aria-labelledby','mac-download-title');
    const h=element('h2','Install Notebooks for Mac');h.id='mac-download-title';d.append(h);
    d.append(element('p','Choose the native Mac app, or keep using the web app. Your private workspace remains in your own connected storage.'));
    if(direct){
      const section=element('section');
      section.append(element('h3','Direct download'),
        element('p','Version '+direct.version+' · '+label[direct.architecture]+' · '+(direct.sizeBytes/1024/1024).toFixed(1)+' MiB'),
        external('Download '+direct.artifactName,direct.url));
      const details=element('details');details.append(element('summary','Verify the package checksum'),element('code',direct.sha256));section.append(details);d.append(section);
      d.append(element('p','The published package has been signature-, notarization-, Gatekeeper- and SHA-256-verified at release. macOS checks the installer on your device.'));
    }
    if(store){
      const section=element('section');section.append(element('h3','Mac App Store'),external('Open in the Mac App Store',store.url));d.append(section);
    }
    const done=element('button','Done');done.type='button';done.onclick=()=>d.close();d.append(done);
    d.addEventListener('close',()=>{d.remove();button.focus()},{once:true});document.body.append(d);d.showModal();
  });
  return true;
}
