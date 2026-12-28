import test from "node:test";
import assert from "node:assert/strict";
import { isPublicSupabaseKey, assertPublicAuthConfig, isAllowedPushEndpoint, pushRegistrationId, isVapidPublicKey } from "../server/security.mjs";
const jwt = role => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({role})).toString("base64url"), "syntheticSignature"].join(".");
test("REG-01 only publishable and legacy anon keys may be exposed", () => {
  assert.equal(isPublicSupabaseKey("sb_publishable_fixture"),true);
  assert.equal(isPublicSupabaseKey(jwt("anon")),true);
  for (const key of ["sb_secret_fake",jwt("service_role"),jwt("authenticated"),"unrecognized","",null]) assert.equal(isPublicSupabaseKey(key),false);
  assert.throws(()=>assertPublicAuthConfig({supabaseUrl:"https://fixture.example",anonKey:"sb_secret_fake"}),/public/);
});
test("REG-02 origin validation fails closed, loopback only in development", () => {
  const anonKey="sb_publishable_fixture";
  for(const supabaseUrl of ["http://example.test","https://user:pass@example.test","https://example.test/path","https://example.test?query=1","not-a-url"]) assert.throws(()=>assertPublicAuthConfig({supabaseUrl,anonKey}));
  assert.doesNotThrow(()=>assertPublicAuthConfig({supabaseUrl:"https://fixture.example",anonKey}));
  assert.doesNotThrow(()=>assertPublicAuthConfig({supabaseUrl:"http://127.0.0.1:1234",anonKey,development:true}));
  assert.throws(()=>assertPublicAuthConfig({supabaseUrl:"http://127.0.0.1:1234",anonKey}));
});
test("REG-03 push destinations reject credentials, ports, foreign host, insecure URL", () => {
  for(const url of ["https://fcm.googleapis.com/fcm/send/fixture","https://updates.push.services.mozilla.com/wpush/v2/fixture","https://web.push.apple.com/fixture","https://a.web.push.apple.com/fixture"]) assert.equal(isAllowedPushEndpoint(url),true);
  for(const url of ["http://fcm.googleapis.com/","https://fcm.googleapis.com:444/","https://u:p@fcm.googleapis.com/","https://fcm.googleapis.com.evil.test/","https://evil.test/","https://127.0.0.1/","https://fcm.googleapis.com/#bad","https://a.fcm.googleapis.com/"]) assert.equal(isAllowedPushEndpoint(url),false);
});
test("REG-04 opaque registration UUID stable on retry and distinct across accounts/endpoints",()=>{
  const a="80000000-0000-4000-8000-000000000001",b="80000000-0000-4000-8000-000000000002",e="https://fcm.googleapis.com/a";
  const id=pushRegistrationId(a,e);
  assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(id,pushRegistrationId(a,e)); assert.notEqual(id,pushRegistrationId(b,e)); assert.notEqual(id,pushRegistrationId(a,e+"b"));
});

import webpush from "web-push";
import { configureVapid } from "../server/worker.mjs";
test("REG-11 invalid or mistaken VAPID key cannot expose secrets or crash worker initialization",()=>{
 const fixture=webpush.generateVAPIDKeys();
 assert.equal(isVapidPublicKey(fixture.publicKey),true);
 assert.equal(isVapidPublicKey(fixture.privateKey),false);
 assert.equal(configureVapid({vapidPublicKey:fixture.privateKey,vapidPrivateKey:fixture.privateKey,vapidSubject:"mailto:test@example.test"}),false);
 assert.equal(configureVapid({vapidPublicKey:fixture.publicKey,vapidPrivateKey:fixture.privateKey,vapidSubject:"mailto:test@example.test"}),true);
 assert.equal(configureVapid({}),false);
});
