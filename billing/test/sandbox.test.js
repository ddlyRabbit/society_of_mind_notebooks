import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Webhook} from 'standardwebhooks';
import {handle} from '../worker.js';
import {trialEnd} from '../service.js';
import {CLIENT_ID} from '../../site-src/community/settings.js';

const origin = 'http://127.0.0.1:8797';
const today = Date.UTC(2027,0,31);
const email = 'tester@example.test';
const url = 'https://test.checkout.dodopayments.com/session';
const business_id = 'bus_test';
const key = 'whsec_'+btoa('test-fixture-only');
const cart = [{product_id:'pdt_lifetime',quantity:1}];
const initial = {
  payment_id:'pay_1', business_id, customer:{customer_id:'cus_one'}, total_amount:2998,
  checkout_session_id:'cks_1', status:'succeeded', disputes:[], product_cart:cart
};

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  const env = {
    BILLING_MODE:'test_mode', TEST_ORIGIN:origin, TESTERS:email+',other@example.test',
    BUSINESS_ID:business_id, QUARTERLY_ID:'pdt_quarterly', LIFETIME_ID:'pdt_lifetime',
    DODO_PAYMENTS_API_KEY:'dodo_test_fixture', DODO_PAYMENTS_WEBHOOK_KEY:key,
    SANDBOX_DB:{prepare:query=>({bind:(...params)=>({
      first:async()=>db.prepare(query).get(...params)??null,
      run:async()=>({meta:db.prepare(query).run(...params)})
    })})}
  };
  const state = {
    env,db,now:today,sessions:[],session:{id:'cks_1',expires_at:new Date(today+900000).toISOString()},
    payment:structuredClone(initial),
    subscription:{subscription_id:'sub_1',customer:initial.customer,status:'active',
      product_id:'pdt_quarterly',payment_frequency_interval:'Month',payment_frequency_count:3,
      next_billing_date:new Date(Date.UTC(2027,3,30)).toISOString()}
  };
  // Exercise the real SDK and its signature verifier. No requests leave this process.
  async function go(input,options) {
    const u = new URL(input);
    if (u.hostname === 'oauth2.googleapis.com') return Response.json({
      aud:CLIENT_ID,expires_in:300,scope:'https://www.googleapis.com/auth/drive.file'
    });
    if (u.hostname === 'www.googleapis.com') {
      const who = options.headers.authorization.split(' ')[1].split('-')[0];
      return Response.json({user:{permissionId:who, emailAddress:who+'@example.test'}});
    }
    assert.equal(u.origin,'https://test.dodopayments.com');
    const path = u.pathname;
    if (path.startsWith('/products/')) {
      const recurring = path.includes('quarterly');
      if (path.endsWith('/localized-prices')) return Response.json({
        items:[{country_code:'IN',currency:'INR',amount:state.badPrice?75000:recurring?14700:150000}]
      });
      return Response.json({business_id,product_id:path.split('/')[2],pricing_mode:'by_country',
        price:{currency:'USD',price:recurring?297:2998,type:recurring?'recurring_price':'one_time_price',
          payment_frequency_interval:'Month',payment_frequency_count:3}});
    }
    if (path === '/checkouts') {
      const body = JSON.parse(options.body);
      state.sessions.push(body);
      state.payment.metadata = body.metadata;
      if (body.product_cart[0].product_id === env.QUARTERLY_ID)
        Object.assign(state.payment,{subscription_id:'sub_1',product_cart:null,total_amount:297});
      return Response.json({checkout_url:url,session_id:'cks_1'});
    }
    if (path === '/checkouts/cks_1') return Response.json(state.session);
    if (path === '/payments/pay_1') return Response.json(state.payment);
    if (path === '/payments/pay_2') return Response.json(state.renewal);
    if (path === '/payments') {
      assert.equal(u.searchParams.get('subscription_id'),'sub_1');
      return Response.json({items:[state.renewal??state.payment]});
    }
    if (path === '/subscriptions/sub_1') return Response.json(state.subscription);
    if (path === '/customers/cus_one/customer-portal/session')
      return Response.json({link:'https://example.test/management'});
    throw Error('Unexpected request '+path);
  }
  state.send = (path,init)=>handle(new Request(origin+path,init),env,go,state.now);
  state.post = async(path,plan,pass='tester-device1',expected=200)=>{
    const res = await state.send('/'+path,{method:'POST',headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({pass,plan})});
    const data = await res.json();
    assert.equal(res.status,expected,JSON.stringify(data));
    return data;
  };
  state.notify = async(type,id='msg1',valid=true)=>{
    const body = JSON.stringify({type,business_id,data:type.startsWith('subscription') ?
      state.subscription : {payment_id:'pay_1',checkout_session_id:'cks_1'}});
    const time = new Date();
    const signature = new Webhook(key).sign(id,time,body);
    return (await state.send('/webhook',{method:'POST',body:body+(valid?'':' '),headers:{
      'webhook-timestamp':String(Math.floor(time/1000)),'webhook-id':id,'webhook-signature':signature
    }})).status;
  };
  state.paid = ()=>Object.assign(state.session,{payment_status:'succeeded',payment_id:'pay_1'});
  return state;
}

test('hidden without explicit isolation, rejects production keys and hosts',async()=>{
  for(const override of [{BILLING_MODE:'live_mode'},{TEST_ORIGIN:'https://other.test'},
    {DODO_PAYMENTS_API_KEY:'dodo_live_fixture'},{SANDBOX_DB:null},{TESTERS:''}]){
    const f = fixture(); Object.assign(f.env,override);
    for(const path of ['/','/app.js','/checkout','/webhook']) assert.equal((await f.send(path)).status,404);
  }
  const f = fixture();
  f.env.TEST_ORIGIN = 'https://notebooks.societyofmind.co';
  assert.equal((await handle(new Request(f.env.TEST_ORIGIN),f.env)).status,404);
});

test('no unauthenticated purchases or portal access, wrong origin and wrong tester denied',async()=>{
  const f=fixture();
  assert.equal((await f.send('/checkout',{method:'POST'})).status,403);
  await f.post('checkout','lifetime','',401);
  await f.post('checkout','lifetime','unknown-device',403);
  await f.post('checkout','__proto__',undefined,400);
  await f.post('portal',null,undefined,404);
  assert.equal(f.sessions.length,0);
});

test('one calendar trial across devices, independent Google accounts, no automatic charge',async()=>{
  const f=fixture(), trial=await f.post('trial');
  assert.equal(trial.expires,Date.UTC(2027,1,28));
  assert.equal(trialEnd(Date.UTC(2028,0,31,12)),Date.UTC(2028,1,29,12));
  assert.equal(trialEnd(Date.UTC(2027,11,8,9)),Date.UTC(2028,0,8,9));
  assert.equal((await f.post('status',null,'tester-device2')).access,'trial');
  assert.equal((await f.post('status',null,'other-device2')).access,'none');
  f.now = trial.expires;
  assert.equal((await f.post('status')).access,'none');
  await f.post('trial',null,undefined,409);
  assert.equal(f.sessions.length,0);
});

test('wrong catalog fails closed, concurrent clicks create one checkout, resume reuses it',async()=>{
  const f=fixture();
  f.badPrice=true;
  await f.post('checkout','lifetime',undefined,502);
  f.badPrice=false;
  const results=await Promise.all([1,2].map(()=>f.send('/checkout',{method:'POST',
    headers:{origin,'content-type':'application/json'},body:JSON.stringify({pass:'tester-device1',plan:'lifetime'})})));
  // An in-flight claim returns 409. Once published both tabs may reuse its URL.
  assert.ok(results.some(r=>r.ok));
  for (const response of results) {
    if (response.ok) assert.deepEqual(await response.json(),{url});
    else assert.equal(response.status,409);
  }
  assert.deepEqual(await f.post('checkout','lifetime'),{url});
  assert.equal(f.sessions.length,1);
  assert.deepEqual(f.sessions[0].product_cart,cart);
  assert.deepEqual(Object.keys(f.sessions[0].metadata),['order']);
  assert.equal(f.sessions[0].customer.email,email);
  assert.equal(f.sessions[0].return_url,origin+'/');
  assert.equal((await f.post('status?status=succeeded')).access,'none');
  f.now+=900001;
  assert.equal((await f.post('status')).order,null);
});

test('signed event, duplicate, refund and stale event, isolated accounts and portal',async()=>{
  const f=fixture();
  await f.post('checkout','lifetime');
  f.paid();
  assert.equal(await f.notify('payment.succeeded','msg1',false),401);
  assert.equal(f.db.prepare('SELECT state FROM orders').get().state,'pending');
  assert.equal(await f.notify('payment.succeeded'),200);
  assert.equal(await f.notify('payment.succeeded'),200);
  assert.equal(f.db.prepare('SELECT revision FROM orders').get().revision,1);
  assert.equal((await f.post('status',null,'tester-device2')).access,'lifetime');
  assert.equal((await f.post('status',null,'other-device2')).access,'none');
  await f.post('portal',null,'other-device2',404);
  assert.equal((await f.post('portal')).url,'https://example.test/management');
  await f.post('checkout','quarterly',undefined,409);
  f.payment.refund_status='partial';
  assert.equal((await f.post('status')).access,'lifetime');
  f.payment.refund_status='full';
  assert.equal(await f.notify('refund.succeeded','msg2'),200);
  assert.equal(await f.notify('payment.succeeded','msg3'),200);
  assert.equal((await f.post('status')).access,'none');
});

test('mismatched business, order, product and session never grant access',async()=>{
  for(const change of [{business_id:'another'},{metadata:{order:'other'}},{product_cart:[]},{checkout_session_id:'other'}]){
    const f=fixture();
    await f.post('checkout','lifetime'); f.paid();
    Object.assign(f.payment,change);
    assert.equal(await f.notify('payment.succeeded'),502);
    assert.equal(f.db.prepare('SELECT state FROM orders').get().state,'pending');
  }
});

test('quarterly restore, pause, renewal, dispute recovery and cancellation at end of term',async()=>{
  const f=fixture();
  await f.post('checkout','quarterly'); f.paid();
  assert.equal((await f.post('status')).access,'quarterly');
  f.subscription.status='on_hold';
  assert.equal(await f.notify('subscription.on_hold'),200);
  assert.equal((await f.post('status')).access,'none');
  f.subscription.status='active';
  f.renewal={...f.payment,payment_id:'pay_2',disputes:[]};
  const end=Date.UTC(2027,6,31);
  f.subscription.next_billing_date=new Date(end).toISOString();
  assert.equal(await f.notify('subscription.renewed','msg2'),200);
  assert.equal((await f.post('status')).expires,end);
  f.renewal.disputes=[{dispute_status:'dispute_opened'}];
  assert.equal((await f.post('status')).access,'none');
  f.renewal.disputes[0].dispute_status='dispute_won';
  assert.equal((await f.post('status')).access,'quarterly');
  f.subscription.status='cancelled';
  f.subscription.cancel_at_next_billing_date=true;
  assert.equal((await f.post('status')).access,'quarterly');
  f.now=end;
  assert.equal((await f.post('status')).access,'none');
  assert.equal((await f.post('status')).order,null);
});

test('no duplicate trial while checkout is pending, no retry during an outstanding debit', async()=>{
  const f=fixture();
  await f.post('checkout','quarterly');
  await f.post('trial',null,undefined,409);
  f.now+=900001;
  Object.assign(f.session,{payment_id:'pay_1',payment_status:'processing'});
  await f.post('checkout','lifetime',undefined,409);
  assert.equal((await f.post('status')).access,'none');
  f.paid();
  assert.equal((await f.post('status')).access,'quarterly');
  assert.equal(f.sessions.length,1);
});

test('a subscription payment does not grant a perpetual licence and vice versa', async()=>{
  const f=fixture();
  await f.post('checkout','lifetime');
  f.paid();
  f.payment.subscription_id='sub_wrong';
  await f.post('status',null,undefined,502);
  const g=fixture();
  await g.post('checkout','quarterly');
  g.paid();
  g.payment.subscription_id=null;
  await g.post('status',null,undefined,502);
});

test('the one-month trial leaves no debit or automatic checkout at expiry', async()=>{
  const f=fixture();
  const page=await f.send('/');
  assert.equal(page.headers.get('cache-control'),'private, no-store');
  const html=await page.text();
  assert.match(html,/Try one month free/);
  assert.doesNotMatch(html,/dodo_test_|whsec_|tester@example.test/);
  const trial=await f.post('trial');
  f.now=trial.expires;
  assert.equal((await f.post('status')).access,'none');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM orders').get().n,0);
});

test('a public hostname never serves the purchase page, script, portal or checkout',async()=>{
  const {env}=fixture();
  env.WEBHOOK_ORIGIN=env.TEST_ORIGIN='https://test.example.org';
  for (const path of ['/','/app.js','/portal','/checkout','/trial','/status']) {
    for (const method of ['GET','POST']) {
      const res=await handle(new Request(env.TEST_ORIGIN+path,{method}),env);
      assert.equal(res.status,404);
    }
  }
  const webhook = await handle(new Request(env.WEBHOOK_ORIGIN+'/webhook',{method:'POST',body:'{}'}),env);
  assert.equal(webhook.status,401);
});
