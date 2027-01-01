// The public pages, JSON-LD and plain text index share page metadata and release flags.
export function discovery({host,source,releases,web,places}){
 const base=host+'/',brand='Notebooks by Society of Mind';
 const ref=id=>({'@id':base+'#'+id});
 const org={'@type':'Organization',...ref('org'),name:'Society of Mind',url:'https://societyofmind.co',logo:base+'icon-512.png'};
 const site={'@type':'WebSite',...ref('site'),url:base,name:'Notebooks',alternateName:brand,publisher:ref('org')};
 const names={windows:'Windows',mac:'macOS',ubuntu:'Ubuntu Linux',android:'Android',remarkable:'reMarkable OS',ios:'iOS'};
 const platforms=Object.entries(names).filter(([key])=>releases[key].state==='out').map(([,name])=>name);
 if(web)platforms.push('Web');
 const license=source+'/blob/main/LICENSE';
 const app={
  '@type':'SoftwareApplication',...ref('app'),name:'Notebooks',alternateName:brand,
  applicationCategory:'ProductivityApplication',operatingSystem:platforms,url:base,
  screenshot:base+'img/desk-notebook-light-1100.webp',
  featureList:['Handwritten and typed notes','PDF annotation','On-device meeting transcription and summaries on supported devices',
   'Handwriting to text','Folders and search','Optional Google Drive sync','Note imports from Obsidian, OneNote, Apple Notes and Samsung Notes'],
  image:base+'icon-512.png',publisher:ref('org'),license,downloadUrl:base+'download',
  description:'An open-source note-taking app for handwriting, typed notes, PDF annotation and on-device meeting transcription on supported hardware.',
  isAccessibleForFree:true,offers:{'@type':'Offer',price:'0',priceCurrency:'USD',url:base+'download'}
 };
 function data(p,url){
  const page={'@type':'WebPage','@id':url,url,name:p.title,description:p.description,
   isPartOf:ref('site'),about:ref('app'),inLanguage:'en'};
  const graph=[page,site,org,app];
  if(p.id==='home'||p.id==='download')page.mainEntity=ref('app');
  if(p.id!=='home'){
   page.breadcrumb={'@type':'BreadcrumbList',itemListElement:[['Notebooks',base],[p.crumb||p.title.split(':')[0],url]]
    .map(([name,item],i)=>({'@type':'ListItem',position:i+1,name,item}))};
  }
  if(p.id==='source-code')page.mainEntity={'@type':'SoftwareSourceCode',name:'Notebooks',codeRepository:source,license,targetProduct:ref('app')};
  if(p.film){
   const f=p.video;
   page.video={'@type':'VideoObject',name:p.film.title,description:p.film.text,thumbnailUrl:[host+'/img/'+p.film.name+'.webp'],
    uploadDate:f.date+'T00:00:00Z',duration:'PT'+Math.round(f.seconds)+'S',contentUrl:host+'/film/'+p.film.name+'.mp4',publisher:ref('org')};
  }
  if(p.asked.length){
   page['@type']='FAQPage';
   page.mainEntity=p.asked.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}));
  }
  return JSON.stringify({'@context':'https://schema.org','@graph':graph}).replace(/</g,'\\u003c');
 }
 function index(pages){
  const lines=['# '+brand,'','> '+app.description,'',
   'Available on '+platforms.join(', ')+'.',
   'Installed apps keep notes on the device and are free forever without sync.'+(web?' The web app requires a Google account.':''),
   'Google Drive sync is free for the first '+places+' users, on up to ten devices per account. Check the Sign Up page for availability.'];
  function group(title,ids){
   const links=ids.map(id=>pages.find(p=>p.id===id)).filter(Boolean);
   if(links.length)lines.push('','## '+title,'',...links.map(p=>'- ['+p.title+']('+host+p.path+'): '+p.description));
  }
  group('Product',['home','download','how-it-works','sign-up','privacy']);
  group('Guides',['import-notes','meeting-notes','android','linux','remarkable']);
  group('Project',['source-code','community']);
  lines.push('- [Notebooks on GitHub]('+source+'): Source code and releases.');
  group('Optional',['privacy-policy','terms']);
  return lines.join('\n')+'\n';
 }
 return {data,index};
}
