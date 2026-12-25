import assert from 'node:assert/strict';
import {createMembershipClient,verifyMembershipLease} from '../web/src/membership-client.js';
const id='12fb5d79-f571-4720-865e-17bdaf2bfe58',other='76bf5ce2-fbce-44dc-8be2-97e8ed5a8a45',lock='fa4dc27a-0615-4e76-b3dd-df4ecb8f8b15';
let now=Date.now(),member=false,online=true,price='₹49',scope=id,nativeCalls=0,finish=0,trial=true,pending=false;
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const publicJwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
const b64=v=>Buffer.from(v).toString('base64url');
const claims={iss:'https://api.societyofmind.co',aud:'som-workspace',sub:id,iat:now,exp:now+3500000,premium:true};
const body=b64(JSON.stringify({alg:'ES256',typ:'som-membership+jwt',v:1}))+'.'+b64(JSON.stringify(claims));
const lease=body+'.'+b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(body)));
assert(await verifyMembershipLease(lease,{publicJwk,identity:id,now}));
assert.equal(await verifyMembershipLease(lease,{publicJwk,identity:other,now}),false);
assert.equal(await verifyMembershipLease(lease,{publicJwk,identity:id,now:now+3600000}),false);
assert.equal(await verifyMembershipLease(lease,{publicJwk,identity:id,now:now-1}),false);
assert.equal(await verifyMembershipLease(body+'.'+b64(new Uint8Array(64)),{publicJwk,identity:id,now}),false);
const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
const state=()=>({enabled:true,signedIn:true,accountToken:scope,entitlement:member?'monthly':pending?'pending':'none',premium:member,trialEligible:trial,purchaseAvailable:!member&&!pending,lease:member?lease:null});
const request=async(path,{body}={})=>{
 if(!online)throw Error('offline');
 const input=body&&JSON.parse(body);
 if(path.endsWith('/status'))return state();
 if(path.endsWith('/begin')){if(member||pending)throw Error('Already entitled or pending');return {accountToken:scope,lockId:lock,product:input.kind==='monthly'?'som_plus_monthly':'som_plus_lifetime',trialEligible:trial,offer:trial?'trial-3m':null};}
 if(path.endsWith('/verify')){member=true;trial=false;return state();}
 if(path.endsWith('/pending')){pending=true;return {ok:true};}
 if(path.endsWith('/cancel'))return {ok:true};
 throw Error('Unexpected path '+path);
};
const native={store:'google',products:async()=>({store:'google',products:[{id:'som_plus_monthly',kind:'monthly',price,trial:true,offer:'trial-3m'},{id:'som_plus_monthly',kind:'monthly',price,trial:false},{id:'som_plus_lifetime',kind:'lifetime',price:'₹1,499',trial:false}]}),purchase:async()=>{nativeCalls++;return {receipts:[{store:'google',kind:'monthly',reference:'synthetic'}]};},restore:async()=>({receipts:[]}),finish:async()=>finish++,manage:async()=>({ok:true})};
const client=createMembershipClient({app:'learn',request,identity:()=>scope,scope:()=>scope,storage,now:()=>now,native,publicJwk,required:true});
assert.equal(await client.canWrite(),false);const quote=(await client.products())[0];assert.equal(quote.price,'₹49');assert(quote.trial);
price='₹59';await assert.rejects(client.purchase(quote),/pricing changed/);assert.equal(nativeCalls,0);
price='₹49';await client.purchase(quote);assert.equal(nativeCalls,1);assert.equal(await client.canWrite(),true);assert.equal((await client.products()).length,0);
const session=await client.beginWriteSession();assert(session.writable&&session.stillCurrent());
online=false;now+=60000;assert((await client.refresh(true)).offline);assert(await client.canWrite());
scope=other;assert(!session.stillCurrent());assert.equal(await client.canWrite(),false);
scope=id;now+=3600000;assert.equal((await client.refresh(true)).premium,false);assert.equal(await client.canWrite(),false);
online=true;member=false;pending=true;assert.equal((await client.products()).length,0);
pending=false;assert.equal((await client.products())[0].trial,false);
const free=createMembershipClient({app:'notebooks',request:async()=>({enabled:false,premium:false}),scope:()=>id,storage:{getItem:()=>null,setItem:()=>{}},required:false,native:null});assert(await free.canWrite());assert.equal((await free.refresh(true)).enabled,false);
const paidDisabled=createMembershipClient({app:'learn',request:async()=>({enabled:false,premium:false}),scope:()=>id,identity:()=>id,storage:{getItem:()=>null,setItem:()=>{}},required:true,native:null});assert.equal(await paidDisabled.canWrite(),false);
console.log('PASS membership client: cryptographic offline lease, account isolation, expiry and clock rollback, changed price, active/pending duplicate prevention, trial history, disabled rollout, session continuity');
