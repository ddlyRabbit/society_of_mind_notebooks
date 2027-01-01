'use strict';
// What the app says to our own server. Signing up for sync stops after the first 500 people. The window may not reach the internet itself, so it asks here.
// people: the pass for Drive, so that Google can tell our server who this is, and a random number for this device. installs: the name of the system. Nothing from the notes.
const SITE='https://notebooks.societyofmind.co';
async function signupPlaces(add,go=fetch){
 const r=await go(SITE+'/api/places',{method:add?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(6000),...(add?{headers:{'content-type':'application/json'},body:'{}'}:{})});
 if(!r.ok)throw Error('No answer');const text=await r.text();if(text.length>1000)throw Error('No answer');return {open:JSON.parse(text).open!==false};
}
async function siteServer({path,data}={},go=fetch){
 if(!['people','installs'].includes(path)||!data||typeof data!=='object')throw Error('Blocked address');const body=JSON.stringify(data);if(body.length>8000)throw Error('Blocked request');
 if(path==='installs'&&process.env.CI)return {status:200,body:{ok:true}}; // our own tests are not people
 const r=await go(SITE+'/api/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/json'},body}),text=await r.text();if(text.length>20000)throw Error('No answer');return {status:r.status,body:JSON.parse(text)};
}
module.exports={signupPlaces,siteServer};
