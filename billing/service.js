// Test mode only. The provider's current records are authoritative even when
// notifications arrive out of order or the browser closes during checkout.
export const prices = {
  quarterly: {USD: 297, INR: 14700},
  lifetime: {USD: 2998, INR: 150000}
};

export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function trialEnd(now) {
  const end = new Date(now);
  const day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + 1, 1);
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth()+1, 0));
  end.setUTCDate(Math.min(day, last.getUTCDate()));
  return end.getTime();
}

function check(condition) {
  if (!condition) throw new Problem(502, 'Could not confirm this purchase with Dodo.');
}

function subId(payment) {
  return payment.subscription_id || payment.subscription_ids?.[0];
}

function reversed(payment) {
  return payment.refund_status === 'full' || payment.disputes.some(
    d => !['dispute_won','dispute_cancelled'].includes(d.dispute_status));
}

export function billing(env, client, now = Date.now()) {
  const db = env.SANDBOX_DB;
  const sql = (query,...values) => db.prepare(query).bind(...values);
  const order = id => sql('SELECT * FROM orders WHERE id=?', id).first();
  const current = person => sql("SELECT * FROM orders WHERE person=? AND state!='closed'", person).first();
  const product = {quarterly:env.QUARTERLY_ID, lifetime:env.LIFETIME_ID};
  const back = env.TEST_ORIGIN + '/';
  const closed = {state:'closed'};

  async function snapshot(row) {
    if (!row.session) return null;
    let paymentId = row.payment;
    if (!paymentId) {
      const session = await client.checkoutSessions.retrieve(row.session);
      check(session.id === row.session);
      if (session.payment_status !== 'succeeded') {
        // A debit can still be processing after the checkout link expires.
        const finished = !session.payment_id || ['failed','cancelled'].includes(session.payment_status);
        return finished && Date.parse(session.expires_at) <= now ? closed : null;
      }
      paymentId = session.payment_id;
    }
    check(paymentId);
    const first = await client.payments.retrieve(paymentId);
    check(first.payment_id === paymentId && first.business_id === env.BUSINESS_ID &&
      first.checkout_session_id === row.session && first.metadata.order === row.id &&
      first.status === 'succeeded' && first.total_amount > 0);
    const customer = first.customer.customer_id;
    check(customer && (!row.customer || customer === row.customer));
    if (row.plan === 'lifetime') {
      const cart = first.product_cart;
      check(!subId(first) && cart?.length === 1 &&
        cart[0].product_id === product.lifetime && cart[0].quantity === 1);
      return {paymentId, customer, state:reversed(first) ? 'revoked' : 'lifetime'};
    }
    const subscription = subId(first);
    check(subscription && (!row.subscription || row.subscription === subscription));
    const sub = await client.subscriptions.retrieve(subscription);
    check(sub.subscription_id === subscription && sub.customer.customer_id === customer &&
      sub.product_id === product.quarterly && sub.payment_frequency_count === 3 &&
      sub.payment_frequency_interval === 'Month');
    const expires = Date.parse(sub.next_billing_date);
    check(Number.isFinite(expires));
    const result = {paymentId, customer, subscription, expires};
    if (['expired','failed'].includes(sub.status) ||
        (sub.status === 'cancelled' && (!sub.cancel_at_next_billing_date || expires <= now))) {
      return {...result, ...closed};
    }
    if (!['active','cancelled'].includes(sub.status) || expires <= now) {
      return {...result, state:'paused'};
    }
    // The initial payment stays bound to this checkout. For a refund or dispute,
    // check the latest successful payment, including subsequent periods.
    const page = await client.payments.list({subscription_id:subscription, status:'succeeded',
      sort_by:'created_at', sort_order:'desc', page_size:1});
    const id = page.items[0]?.payment_id;
    check(id);
    const latest = id === paymentId ? first : await client.payments.retrieve(id);
    check(latest.payment_id === id && latest.business_id === env.BUSINESS_ID &&
      latest.customer.customer_id === customer && subId(latest) === subscription && latest.status === 'succeeded');
    return {...result, state:reversed(latest) ? 'paused' : 'quarterly'};
  }

  async function refresh(row) {
    if (!row || row.state === 'closed') return null;
    const info = await snapshot(row);
    if (!info) return row;
    const updated = await sql(`UPDATE orders SET state=?, payment=?, subscription=?, customer=?,
      expires=?, url=NULL, revision=revision+1 WHERE id=? AND revision=? RETURNING *`,
      info.state,info.paymentId??null,info.subscription??null,info.customer??null,
      info.expires??null,row.id,row.revision).first();
    if (!updated) throw new Problem(409,'The order changed. Refresh and try again.');
    return updated.state === 'closed' ? null : updated;
  }

  async function status(person) {
    const row = await refresh(await current(person));
    const trial = await sql('SELECT expires FROM trials WHERE person=?',person).first();
    const paid = row?.state === 'quarterly' || row?.state === 'lifetime';
    const trying = !paid && trial?.expires > now;
    return {
      access: paid ? row.state : trying ? 'trial' : 'none',
      expires: paid ? row.expires : trying ? trial.expires : null,
      canTry: !row && !trial && !await sql('SELECT id FROM orders WHERE person=? AND payment IS NOT NULL',person).first(),
      order: row?.state ?? null, plan:row?.plan ?? null, portal:!!row?.customer
    };
  }

  async function checkCatalog(plan) {
    const id = product[plan];
    const [item, local] = await Promise.all([
      client.products.retrieve(id), client.products.localizedPrices.list(id)
    ]);
    const price = item.price;
    check(item.business_id === env.BUSINESS_ID && item.product_id === id && item.pricing_mode === 'by_country' &&
      price.currency === 'USD' && price.price === prices[plan].USD &&
      !price.trial_period_days && !price.discount && !price.discount_bps &&
      !price.pay_what_you_want && !price.purchasing_power_parity);
    check(plan === 'quarterly' ? price.type === 'recurring_price' &&
      price.payment_frequency_interval === 'Month' && price.payment_frequency_count === 3
      : price.type === 'one_time_price');
    check(local.items.length === 1 && local.items[0].country_code === 'IN' &&
      local.items[0].currency === 'INR' && local.items[0].amount === prices[plan].INR);
  }

  async function checkout(user, plan) {
    if (!Object.hasOwn(product,plan)) throw new Problem(400,'Unknown plan.');
    const existing = await refresh(await current(user.id));
    if (existing?.plan === plan && existing.url) return {url:existing.url};
    if (existing) throw new Problem(409,'Manage the existing order first.');
    const id = crypto.randomUUID();
    const claim = await sql('INSERT OR IGNORE INTO orders (id, person, plan) VALUES (?,?,?)',
      id, user.id, plan).run();
    if (!claim.meta.changes) throw new Problem(409,'Checkout already in progress.');
    try {
      await checkCatalog(plan);
      const session = await client.checkoutSessions.create({
        product_cart:[{product_id:product[plan],quantity:1}],
        customer:{email:user.email},
        feature_flags:{allow_customer_editing_email:false,allow_discount_code:false,always_create_new_customer:true},
        metadata:{order:id}, return_url:back, cancel_url:back, session_expires_in_minutes:15
      });
      const url = new URL(session.checkout_url);
      check(url.origin === 'https://test.checkout.dodopayments.com' && session.session_id);
      await sql("UPDATE orders SET session=?, url=?, state='pending' WHERE id=?",
        session.session_id,url.href,id).run();
      return {url:url.href};
    } catch (error) {
      await sql("DELETE FROM orders WHERE id=? AND state='creating'",id).run();
      throw error;
    }
  }

  async function webhook(request) {
    const raw = await request.text(), headers = Object.fromEntries(request.headers);
    const id = headers['webhook-id'];
    let event;
    try { event = client.webhooks.unwrap(raw,{headers}); }
    catch { throw new Problem(401,'Invalid webhook.'); }
    if (!id || event.business_id !== env.BUSINESS_ID) throw new Problem(403,'Wrong business.');
    if (await sql('SELECT id FROM deliveries WHERE id=?',id).first()) return;
    const {type,data} = event;
    if (!/^(subscription\.|payment\.succeeded$|refund\.succeeded$|dispute\.)/.test(type)) return;
    const source = /^(refund|dispute)\./.test(type) ? await client.payments.retrieve(data.payment_id) : data;
    let row = await sql('SELECT * FROM orders WHERE subscription=? OR session=?',
      subId(source)??null,source.checkout_session_id??null).first();
    if (!row && source.metadata?.order) row = await order(source.metadata.order);
    if (!row) return; // An unrelated test product.
    if (!row.session) throw new Problem(503,'Checkout is being saved.');
    await refresh(row);
    await sql('INSERT OR IGNORE INTO deliveries VALUES (?,?)',id,now).run();
  }

  async function action(user, path, plan) {
    if (path === '/checkout') return checkout(user,plan);
    if (path === '/trial') {
      if (!(await status(user.id)).canTry) throw new Problem(409,'Trial already used.');
      await sql('INSERT OR IGNORE INTO trials VALUES (?,?)',user.id,trialEnd(now)).run();
    } else if (path === '/portal') {
      const row = await current(user.id);
      if (!row?.customer) throw new Problem(404,'No billing account.');
      const session = await client.customers.customerPortal.create(row.customer,{return_url:back,send_email:false});
      return {url:session.link};
    } else if (path !== '/status') throw new Problem(404,'Unknown action.');
    return status(user.id);
  }
  return {action,webhook};
}
