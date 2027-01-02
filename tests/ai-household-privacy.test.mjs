// Regression: shared household pantry != shared private AI conversation.
// Uses actual HTTP routes and isolated PostgreSQL/PGlite; provider is a local
// synthetic stub. No .env, real Supabase, Gemini API key, or user data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { createServer } from 'node:http';
import { localDb } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';

const users = ['owner', 'member', 'outsider'].map(name => ({
  id: uuid(), email: name + '@example.test', token: 'household-ai-' + name + '-' + uuid(),
  email_confirmed_at: new Date().toISOString(), user_metadata: { display_name: 'QA-' + name },
}));
const privateA = 'OA-HISTORY-CINNAMON-ALFA';
const privateB = 'MB-HISTORY-PUMPKIN-BETA';
const secretGroup = 'GROUP-CHAT-JULIETT';
const providerReply = 'Dùng một công thức phù hợp với kho và kiểm tra nguyên liệu trước khi nấu.';

await test('Same-household AI privacy (HTTP + SQL + mock provider)', async t => {
  const db = await localDb({ authUsers: users });
  const calls = [];
  const config = {
    localDemo: true, geminiTestMode: true,
    geminiKey: 'fixture-never-real', geminiModel: 'fixture-model',
    aiFetch: async (url, options) => {
      assert.match(String(url), /generativelanguage\.googleapis\.com/);
      calls.push(JSON.parse(options.body));
      return new Response(JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: providerReply }] } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  };
  const server = createServer(createApp({ db, config, localUsers: users }));
  let base, space, a, b, group, rice, carrots, pantry, unit, prefsA, prefsB, before;

  async function api(path, { user = 'owner', method = 'GET', body, status = [200] } = {}) {
    const actor = users.find(x => x.email === user + '@example.test');
    const response = await fetch(base + path, {
      method,
      headers: { Authorization: 'Bearer ' + actor.token,
        ...(body !== undefined ? { 'Content-Type': 'application/json', 'Idempotency-Key': uuid() } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    assert.ok(status.includes(response.status), method + ' ' + path + ' got ' + response.status + ': ' + JSON.stringify(data).slice(0, 300));
    return data;
  }
  const path = suffix => '/spaces/' + space + suffix;
  const conversationPath = id => path('/ai-conversations/' + id + '/messages');
  const newChat = (user, title) => api(path('/ai-conversations'), { user, method: 'POST', body: { title } });
  const send = (user, id, content, extras = {}, expected = [200]) => api(conversationPath(id), {
    user, method: 'POST', status: expected, body: {
      content, goal: 'taste', servings: 2, recipe_source:'pantry', allow_provider: true, synthetic_data: true, ...extras,
    }
  });
  const getMessages = (user, id, expected = [200]) => api(conversationPath(id), { user, status: expected });
  function lastPayload() {
    const payload = calls.at(-1);
    const current = payload.contents.at(-1);
    return {
      raw: JSON.stringify(payload),
      history: payload.contents.slice(0, -1),
      context: JSON.parse(current.parts[0].text.split('\n').slice(1).join('\n')),
    };
  }
  const date = n => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0,10);

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
    a = await api('/me');
    b = await api('/me', { user: 'member' });
    await api('/me', { user: 'outsider' });
    assert.notEqual(a.id, b.id);
    space = (await api('/spaces')).find(s => s.kind === 'personal').id;
    const catalog = await api(path('/catalog'));
    rice = catalog.foods.find(f => f.name === 'Gạo trắng');
    carrots = catalog.foods.find(f => f.name === 'Cà rốt');
    pantry = catalog.locations.find(l => l.storage_type === 'pantry');
    unit = catalog.units.find(u => u.symbol === 'g');
    assert.ok(rice && carrots && pantry && unit);

    const ingest = await api(path('/intake-batches'), { method: 'POST', body: { method:'manual', lines: [
      {food_id: rice.id, quantity_input: 430, input_unit_id: unit.id, location_id: pantry.id, acquired_on: date(0), actual_expiry_on: date(7)},
      {food_id: carrots.id, quantity_input: 180, input_unit_id: unit.id, location_id: pantry.id, acquired_on: date(0), actual_expiry_on: date(1)}
    ] } });
    await api(path('/intake-batches/' + ingest.id + '/confirm'), { method: 'POST', body: { revision: ingest.revision, acknowledge_duplicate_source: false } });

    await t.test('1. Converting owner pantry to same-ID household preserves existing private AI; member joins identical pantry', async () => {
      const original = await newChat('owner', 'Private before household');
      const local = await send('owner', original.id, privateA + '-PREJOIN', { allow_provider: false, synthetic_data: false });
      assert.equal(local.structured_result.provider, 'algorithm');
      assert.equal(calls.length, 0);
      group = await api('/spaces', { method:'POST', body:{ kind:'household', name:'Synthetic same household', convert_space_id:space, confirm_share:true } });
      assert.equal(group.id, space);
      const invitation = await api(path('/invitations'), { method:'POST', body:{ email:'member@example.test', role:'member' } });
      await api('/invitations/accept', { user:'member', method:'POST', body:{ token:invitation.token } });
      const memberSpaces = await api('/spaces', { user:'member' });
      assert.ok(memberSpaces.some(s => s.id===space && s.kind==='household'));
      const members = await api(path('/members'));
      assert.ok(members.some(m => m.user_id===a.id && m.role==='owner'));
      assert.ok(members.some(m => m.user_id===b.id && m.role==='member'));
      before = await api(path('/inventory'));
      assert.deepEqual(await api(path('/inventory'), { user:'member' }), before);
      assert.equal(Number(before.summary.find(x => x.food_id===rice.id).total_qty), 430);
      assert.deepEqual(await api(path('/ai-conversations'), { user:'member' }), []);
      assert.ok((await api(path('/ai-conversations'))).some(c => c.id === original.id));
      assert.ok((await getMessages('owner', original.id)).some(m => m.content === privateA+'-PREJOIN'));
      await getMessages('member', original.id, [403,404]);
      await send('member', original.id, 'Cố đọc tin người khác', {}, [403,404]);
      assert.equal(calls.length, 0, 'Rejected access must never reach provider');
    });

    await t.test('2. Same-household user profile and food preferences are private by account', async () => {
      await api('/me/preferences', { method:'PUT', body:{ goal:'quick', max_cook_minutes:15, timezone:'Asia/Ho_Chi_Minh' } });
      await api('/me/preferences', { user:'member', method:'PUT', body:{ goal:'taste', max_cook_minutes:45, timezone:'Asia/Ho_Chi_Minh' } });
      await api('/me/dietary-groups', { method:'PUT', body:{ groups:['fish'] } });
      await api('/me/dietary-groups', { user:'member', method:'PUT', body:{ groups:['spicy'] } });
      await api(path('/preferences/foods'), { method:'PUT', body:{ food_id: rice.id, preference:'like', note:'OWNER-PRIVATE-NOTE' } });
      await api(path('/preferences/foods'), { user:'member', method:'PUT', body:{ food_id: carrots.id, preference:'like', note:'MEMBER-PRIVATE-NOTE' } });
      prefsA = await api('/me'); prefsB = await api('/me', { user:'member' });
      assert.deepEqual(prefsA.preferences.dietary_groups, ['fish']);
      assert.deepEqual(prefsB.preferences.dietary_groups, ['spicy']);
      assert.equal(prefsA.preferences.goal,'quick');
      assert.equal(prefsB.preferences.goal,'taste');
      assert.equal(prefsA.preferences.max_cook_minutes,15);
      assert.equal(prefsB.preferences.max_cook_minutes,45);
      const foodA = await api('/me/food-preferences');
      const foodB = await api('/me/food-preferences', { user:'member' });
      assert.ok(foodA.some(x=>x.food_id===rice.id && x.note==='OWNER-PRIVATE-NOTE'));
      assert.ok(foodB.some(x=>x.food_id===carrots.id && x.note==='MEMBER-PRIVATE-NOTE'));
      assert.ok(!JSON.stringify(foodA).includes('MEMBER-PRIVATE-NOTE'));
      assert.ok(!JSON.stringify(foodB).includes('OWNER-PRIVATE-NOTE'));
    });

    let ownerChat, memberChat;
    await t.test('3. Each account creates and lists only its own conversation in same household', async () => {
      ownerChat = await newChat('owner', 'Owner new private thread');
      memberChat = await newChat('member', 'Member new private thread');
      assert.notEqual(ownerChat.id,memberChat.id);
      const listA = await api(path('/ai-conversations'));
      const listB = await api(path('/ai-conversations'), { user:'member' });
      assert.ok(listA.some(c=>c.id===ownerChat.id) && listB.some(c=>c.id===memberChat.id));
      assert.ok(listA.every(c=>c.id!==memberChat.id) && listB.every(c=>c.id!==ownerChat.id));
      assert.ok(!JSON.stringify(listA).includes('Member new private thread'));
      assert.ok(!JSON.stringify(listB).includes('Owner new private thread'));
      await api(path('/ai-conversations'), { user:'outsider', status:[403,404] });
    });

    await t.test('4. The real AI endpoint uses same shared stock but different private preferences; no group chat or notes', async () => {
      await api(path('/chat/messages'), { method:'POST', body:{ body:secretGroup } });
      assert.ok((await api(path('/chat/messages'), { user:'member' })).messages.some(x=>x.body===secretGroup));
      const rA = await send('owner', ownerChat.id, privateA);
      assert.equal(rA.structured_result.provider,'gemini');
      assert.equal(rA.structured_result.provider_status,'success');
      const pA = lastPayload();
      const rB = await send('member', memberChat.id, privateB);
      assert.equal(rB.structured_result.provider,'gemini');
      assert.equal(rB.structured_result.provider_status,'success');
      const pB = lastPayload();
      assert.deepEqual(pA.context.inventory, pB.context.inventory);
      assert.ok(pA.context.inventory.some(l=>l.food_name===rice.name && Number(l.quantity)===430));
      assert.deepEqual(pA.context.dietary_group_rules,['fish']);
      assert.deepEqual(pB.context.dietary_group_rules,['spicy']);
      assert.deepEqual(pA.context.food_preference_rules,[{name:rice.name,rule:'like'}]);
      assert.deepEqual(pB.context.food_preference_rules,[{name:carrots.name,rule:'like'}]);
      assert.deepEqual(pA.history,[]);
      assert.deepEqual(pB.history,[]);
      assert.ok(pA.raw.includes(privateA) && !pA.raw.includes(privateB));
      assert.ok(pB.raw.includes(privateB) && !pB.raw.includes(privateA));
      for(const p of [pA,pB]) {
        for(const secret of [secretGroup,'OWNER-PRIVATE-NOTE','MEMBER-PRIVATE-NOTE',a.id,b.id,users[0].email,users[1].email,users[0].token,users[1].token,ownerChat.id,memberChat.id]) {
          assert.ok(!p.raw.includes(secret),'Unexpected private identifier in provider payload: '+secret);
        }
      }
      assert.ok(!(await api(path('/chat/messages'))).messages.some(x=>String(x.body).includes(privateA) || String(x.body).includes(privateB)));
    });

    await t.test('5. AI follow-up history includes only successful messages from that user and that conversation', async () => {
      // A failed/non-opted-in message is never included retroactively.
      await send('owner',ownerChat.id,privateA+'-LOCAL-ONLY',{allow_provider:false,synthetic_data:false});
      const rA = await send('owner',ownerChat.id,'OA-FOLLOWUP-CHARLIE');
      assert.equal(rA.structured_result.provider,'gemini');
      const pA = lastPayload();
      const rB = await send('member',memberChat.id,'MB-FOLLOWUP-DELTA');
      assert.equal(rB.structured_result.provider,'gemini');
      const pB = lastPayload();
      assert.equal(pA.history.length,2);
      assert.equal(pB.history.length,2);
      assert.equal(pA.history[0].parts[0].text,privateA);
      assert.equal(pB.history[0].parts[0].text,privateB);
      assert.ok(!pA.raw.includes(privateB) && !pA.raw.includes('LOCAL-ONLY'));
      assert.ok(!pB.raw.includes(privateA));
      // A newly created thread by the SAME account also starts without prior history.
      const another = await newChat('owner','Owner second private thread');
      const r = await send('owner',another.id,'OA-NEW-THREAD-ECHO');
      assert.equal(r.structured_result.provider,'gemini');
      assert.deepEqual(lastPayload().history,[]);
      assert.ok(!lastPayload().raw.includes(privateA) && !lastPayload().raw.includes(privateB));
    });

    await t.test('6. Selecting another diner combines only their relevant food rules, never the other AI history or notes', async () => {
      const r = await send('member',memberChat.id,'MB-COOK-FOR-TWO',{memberIds:[a.id]});
      assert.equal(r.structured_result.provider,'gemini');
      const p = lastPayload();
      assert.deepEqual(new Set(p.context.dietary_group_rules),new Set(['fish','spicy']));
      assert.ok(p.context.food_preference_rules.some(x=>x.name===rice.name && x.rule==='like'));
      assert.ok(p.context.food_preference_rules.some(x=>x.name===carrots.name && x.rule==='like'));
      assert.ok(!p.raw.includes(privateA) && !p.raw.includes('OWNER-PRIVATE-NOTE') && !p.raw.includes(a.id));
      assert.deepEqual((await api('/me', { user:'member' })).preferences.dietary_groups,['spicy']);
      assert.deepEqual((await api('/me')).preferences.dietary_groups,['fish']);
    });

    await t.test('7. Guessed conversation ID cannot read or post as member, owner, or outsider; no writes or provider call', async () => {
      const rowsA=await getMessages('owner',ownerChat.id);
      const rowsB=await getMessages('member',memberChat.id);
      const beforeCalls=calls.length;
      assert.ok(rowsA.some(m=>m.content===privateA));
      assert.ok(rowsB.some(m=>m.content===privateB));
      assert.ok(!JSON.stringify(rowsA).includes(privateB));
      assert.ok(!JSON.stringify(rowsB).includes(privateA));
      for(const [user,id] of [['member',ownerChat.id],['owner',memberChat.id],['outsider',ownerChat.id]]) {
        await getMessages(user,id,[403,404]);
        await send(user,id,'UNAUTHORIZED-PRIVATE-WRITE',{},[403,404]);
      }
      assert.equal(calls.length,beforeCalls);
      assert.deepEqual(await getMessages('owner',ownerChat.id),rowsA);
      assert.deepEqual(await getMessages('member',memberChat.id),rowsB);
      assert.deepEqual(await api(path('/inventory')),before);
      assert.deepEqual(await api(path('/inventory'),{user:'member'}),before);
    });

  } finally {
    if(server.listening) await new Promise(resolve=>server.close(resolve));
    await db.close();
  }
});
