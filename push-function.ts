import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const must = (r) => { if (r.error) throw r.error; return r.data; };
  try {
    let row = must(await db.from('push_keys').select('keys').eq('id', 1).maybeSingle());
    if (!row) {
      await db.from('push_keys').insert({ id: 1, keys: webpush.generateVAPIDKeys() });
      row = must(await db.from('push_keys').select('keys').eq('id', 1).single());
    }
    webpush.setVapidDetails('https://liorwassa.github.io/tokef-/', row.keys.publicKey, row.keys.privateKey);
    const { action } = await req.json().catch(() => ({}));
    if (action === 'key') return reply({ key: row.keys.publicKey });

    const send = async (userIds, title, body) => {
      const subs = must(await db.from('push_subs').select('endpoint, sub').in('user_id', userIds));
      let ok = 0;
      for (const s of subs) {
        try { await webpush.sendNotification(s.sub, JSON.stringify({ title, body })); ok++; }
        catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint); else console.error(e.statusCode, e.body); }
      }
      return ok;
    };

    if (action === 'test') {
      const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
      const { data } = await db.auth.getUser(token);
      if (!data.user) return reply({ error: 'not signed in' }, 401);
      return reply({ sent: await send([data.user.id], 'מעקב תוקף', 'התראת ניסיון: ההתראות עובדות') });
    }

    const day = (add) => new Date(Date.now() + add * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    const rows = must(await db.from('batches').select('id, store_id, qty, expiry, products(name)')
      .eq('status', 'active').gt('qty', 0).gte('expiry', day(0)).lte('expiry', day(7)));
    const done = new Set();
    for (let i = 0; i < rows.length; i += 100) {
      must(await db.from('push_log').select('batch_id').in('batch_id', rows.slice(i, i + 100).map((r) => r.id)))
        .forEach((l) => done.add(l.batch_id));
    }
    let sent = 0;
    for (const r of rows.filter((x) => !done.has(x.id))) {
      const owners = must(await db.from('members').select('user_id').eq('store_id', r.store_id).eq('role', 'owner')).map((m) => m.user_id);
      const date = r.expiry.split('-').reverse().join('.');
      if (await send(owners, 'תוקף מתקרב', `${r.products.name}: ${r.qty} יחידות, תוקף ${date}`)) {
        must(await db.from('push_log').insert({ batch_id: r.id })); sent++;
      }
    }
    return reply({ sent });
  } catch (e) { console.error(e); return reply({ error: String(e.message || e) }, 500); }
});
