import {platformDownloadsConfig} from './platform-downloads-config.js';
import {macOSReleaseConfig} from './macos-release-config.js';
import {validatedMacPackage,validatedMacStore} from './macos-download.js';

const REPO='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/';
const VERSION=/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const SHA=/^[a-f0-9]{64}$/;
const ID='co.societyofmind.notebooks';
const date=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT/.test(value)&&Number.isFinite(Date.parse(value));
const spec={
  windows:{architecture:'x64',tag:'windows',name:v=>'Notebooks-'+v+'-windows-x64.exe',extension:'.exe',max:2*1024**3,checks:['authenticode','manifestSignature','packageIdentity','publishedBytes']},
  linux:{architecture:'amd64',tag:'linux',name:v=>'Notebooks-'+v+'-ubuntu-amd64.deb',extension:'.deb',max:2*1024**3,checks:['manifestSignature','packageIdentity','publishedBytes']},
  android:{architecture:'universal',tag:'android',name:v=>'Notebooks-'+v+'.apk',extension:'.apk',max:200*1024**2,checks:['signature','packageIdentity','publishedBytes']}
};
// Signed/publicly verified source receipts are maintained alongside release
// policy, not inferred from GitHub /latest, user agent, or missing downloads.
export function validateDirectDownload(platform,release,expectedSigner){
  const s=spec[platform];
  if(!s||release?.platform!==platform||release.channel!=='direct'||release.appId!==ID||
     !SHA.test(expectedSigner||'')||release.signerFingerprint!==expectedSigner||
     !VERSION.test(release.version||'')||release.version.length>64||release.architecture!==s.architecture||
     !Number.isSafeInteger(release.build)||release.build<1||!SHA.test(release.sha256||'')||
     !Number.isSafeInteger(release.sizeBytes)||release.sizeBytes<1024||release.sizeBytes>s.max||!date(release.verifiedAt))return null;
  if(!s.checks.every(key=>release.verification?.[key]==='verified'))return null;
  const name=s.name(release.version),url=REPO+'notebooks-'+s.tag+'-'+release.version+'/'+name;
  if(release.artifactName!==name||release.url!==url)return null;
  return Object.freeze({url,name,version:release.version,sizeBytes:release.sizeBytes,sha256:release.sha256,architecture:release.architecture});
}
export function validateIOSListing(listing){
  if(listing?.platform!=='ios'||listing.bundleId!==ID||listing.verifiedPublic!==true||!date(listing.verifiedAt))return null;
  try{
    const u=new URL(listing.url);
    if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)return null;
    if(listing.channel==='app-store'&&u.hostname==='apps.apple.com'&&/^\/(?:[a-z]{2}\/)?app\/(?:[A-Za-z0-9%._-]+\/)?id[0-9]{5,20}\/?$/.test(u.pathname))
      return Object.freeze({url:u.href,label:'App Store'});
    if(listing.channel==='testflight'&&listing.verifiedAccess===true&&u.hostname==='testflight.apple.com'&&/^\/join\/[A-Za-z0-9]{8}\/?$/.test(u.pathname))
      return Object.freeze({url:u.href,label:'Public TestFlight beta'});
  }catch{}
  return null;
}
function element(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function link(text,url){const a=element('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function directRow(list,title,release,ext,architecture){
  const li=element('li'),name=element('strong',title);li.append(name);
  if(release){
    li.append(link('Download '+ext,release.url),element('small','v'+release.version+' · '+architecture+' · '+(release.sizeBytes/1024**2).toFixed(1)+' MiB'));
    const details=element('details');details.append(element('summary','SHA-256 checksum'),element('code',release.sha256));li.append(details);
  }else li.append(element('small','Not yet available'));
  list.append(li);return li;
}
export function mountPlatformDownloads(root,{config=platformDownloadsConfig,macConfig=macOSReleaseConfig}={}){
  if(!root||root.dataset.downloadsWired)return;
  root.dataset.downloadsWired='1';
  const list=root.querySelector('ul');if(!list)return;
  for(const [key,title,ext,architecture] of [['windows','Windows','.exe','x64'],['linux','Ubuntu','.deb','amd64']])
    directRow(list,title,validateDirectDownload(key,config?.[key],config?.expectedSigners?.[key]),ext,architecture);
  const mac=validatedMacPackage(macConfig?.direct,macConfig?.expectedTeamId),store=validatedMacStore(macConfig?.appStore);
  const macRow=directRow(list,'macOS',mac,'.dmg','Apple silicon');
  if(store){if(!mac)macRow.querySelector('small')?.remove();macRow.append(link('Mac App Store',store.url))}
  directRow(list,'Android',validateDirectDownload('android',config?.android,config?.expectedSigners?.android),'.apk','Universal');
  const iosRow=element('li');iosRow.append(element('strong','iPhone and iPad'));
  const ios=validateIOSListing(config?.ios);
  iosRow.append(ios?link(ios.label,ios.url):element('small','Not publicly available yet'));
  list.append(iosRow);
}
