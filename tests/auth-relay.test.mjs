import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createAuthRelay, authRelayEnabled } from "../server/auth-relay.mjs";

test("loopback Auth relay guards and forwards only the allowed Supabase routes",async()=>{
  const config={authLocalRelay:true,host:"127.0.0.1",port:0,supabaseUrl:"https://fixture-project.supabase.co",anonKey:"sb_publishable_fixture"};
  const calls=[];
  const app=express();
  app.use("/api/auth-relay",createAuthRelay(config,async(url,init)=>{
    calls.push({url:String(url),...init});
    if(url.pathname.endsWith("/logout")) return new Response(null,{status:204});
    return Response.json({code:"invalid_credentials",message:"Invalid login credentials"},{status:400});
  }));
  const server=app.listen(0,"127.0.0.1");
  await new Promise(r=>server.once("listening",r));
  config.port=server.address().port;
  const origin="http://127.0.0.1:"+config.port;
  const api=origin+"/api/auth-relay";
  const send=(path,method="POST",body={email:"qa@example.test",password:"fixture-only"},headers={})=>
    fetch(api+path,{method,headers:{Origin:origin,"Content-Type":"application/json",Authorization:"Bearer sb_publishable_fixture",...headers},...(method!=="GET"?{body:JSON.stringify(body)}:{})});
  try {
    assert.equal(authRelayEnabled(config,false),true);
    assert.equal(authRelayEnabled(config,true),false);
    assert.equal(authRelayEnabled({...config,host:"0.0.0.0"},false),false);
    assert.equal(authRelayEnabled({...config,supabaseUrl:"https://supabase.co.attacker.test"},false),false);
    let res=await send("/token?grant_type=password");
    assert.equal(res.status,400);assert.equal((await res.json()).code,"invalid_credentials");
    assert.equal(res.headers.get("cache-control"),"no-store");
    assert.equal(calls[0].url,"https://fixture-project.supabase.co/auth/v1/token?grant_type=password");
    assert.equal(calls[0].headers.apikey,config.anonKey);
    assert.equal(calls[0].redirect,"error");
    assert.equal(JSON.parse(calls[0].body).email,"qa@example.test");
    res=await send("/token?grant_type=refresh_token","POST",{refresh_token:"fixture-only"});
    assert.equal(res.status,400);
    res=await send("/signup?redirect_to="+encodeURIComponent(origin));
    assert.equal(res.status,400);
    res=await send("/recover?redirect_to="+encodeURIComponent(origin));
    assert.equal(res.status,400);
    assert.equal((await send("/user","GET")).status,400);
    assert.equal((await send("/user","PUT",{password:"fixture-only"})).status,400);
    assert.equal((await send("/logout?scope=global","POST",{})).status,204);
    const count=calls.length;
    assert.equal((await send("/token?grant_type=password","POST",{}, {Origin:"https://other.example"})).status,403);
    assert.equal((await send("/token?grant_type=password","POST",{},{Origin:"null"})).status,403);
    assert.equal((await send("/token?grant_type=password","POST",{},{ "Sec-Fetch-Site":"cross-site"})).status,403);
    assert.equal((await send("/token?grant_type=http://example.test")).status,400);
    assert.equal((await send("/token?grant_type=password&url=https://other.example")).status,400);
    assert.equal((await send("/signup?redirect_to="+encodeURIComponent("https://other.example"))).status,400);
    assert.equal((await send("/admin/users","GET")).status,404);
    assert.equal((await send("/token","GET")).status,404);
    assert.equal(calls.length,count);
  }finally {await new Promise(r=>server.close(r))}
});
