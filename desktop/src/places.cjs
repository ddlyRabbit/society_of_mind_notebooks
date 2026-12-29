'use strict';
// Signing up for sync stops after the first 500 people. The window may not reach the internet itself, so it asks here.
// Only "is there a place?" or "one more" is sent: no account, no name, nothing from the notes.
const SITE='https://notebooks.societyofmind.co';
async function signupPlaces(add,go=fetch){
 const r=await go(SITE+'/api/places',{method:add?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(6000),...(add?{headers:{'content-type':'application/json'},body:'{}'}:{})});
 if(!r.ok)throw Error('No answer');const text=await r.text();if(text.length>1000)throw Error('No answer');return {open:JSON.parse(text).open!==false};
}
module.exports={signupPlaces};
