// Optional, loopback-only transport for the existing Supabase Auth SDK.
// It never uses the SQL login, changes authentication policy, logs secrets,
// sends mail on its own, or proxies arbitrary hosts or paths.
import express from "express";
import { rateLimit } from "express-rate-limit";

const allowed = new Map([
  ["/settings", ["GET"]], ["/token", ["POST"]],
  ["/signup", ["POST"]], ["/recover", ["POST"]],
  ["/user", ["GET", "PUT"]], ["/logout", ["POST"]],
  ["/verify", ["POST"]],
]);
const queries = {
  "/token": new Set(["grant_type"]), "/signup": new Set(["redirect_to"]),
  "/recover": new Set(["redirect_to"]), "/logout": new Set(["scope"]),
  "/verify": new Set(["redirect_to"]),
};
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);
const reject = (res, status, code) => res.status(status).json({code, message:code});

export function authRelayEnabled(config, localUsers) {
  if (localUsers || config.authLocalRelay !== true || !loopback.has(config.host === "::1" ? "[::1]" : config.host)) return false;
  try {
    const u = new URL(config.supabaseUrl);
    return u.protocol === "https:" && u.hostname.endsWith(".supabase.co") &&
      !u.username && !u.password && !u.search && !u.hash && u.pathname === "/";
  } catch { return false; }
}

export function createAuthRelay(config, upstreamFetch = globalThis.fetch) {
  const router=express.Router();
  router.use((req,res,next)=>{
    if(!authRelayEnabled(config, false)) return reject(res,404,"auth_relay_disabled");
    let origin;
    try {
      const local = new URL("http://" + req.get("host"));
      if (!loopback.has(local.hostname) || local.username || local.password ||
          local.pathname !== "/" || local.search || local.hash ||
          (Number(local.port || 80) !== config.port)) throw Error();
      origin = local.origin;
    } catch {return reject(res,403,"auth_relay_origin");}
    // Same-origin browser requests only; no cross-site form or CORS use.
    if ((req.get("origin") && req.get("origin") !== origin) ||
        req.get("sec-fetch-site") === "cross-site")
      return reject(res,403,"auth_relay_origin");
    if (!allowed.get(req.path)?.includes(req.method))
      return reject(res,404,"auth_relay_route");
    if (!["GET","HEAD"].includes(req.method) && req.get("origin") !== origin)
      return reject(res,403,"auth_relay_origin");
    res.locals.authRelayOrigin=origin;
    res.set("Cache-Control","no-store");
    next();
  });
  router.use(rateLimit({windowMs:60000,limit:60,standardHeaders:"draft-7",legacyHeaders:false,
    message:{code:"over_request_rate_limit",message:"Too many requests"}}));
  router.use(express.json({limit:"32kb",strict:true}));
  router.use(async (req,res)=>{
    const incoming = new URL(req.url, res.locals.authRelayOrigin);
    const target = new URL("/auth/v1"+req.path,new URL(config.supabaseUrl).origin);
    const permitted = queries[req.path] ?? new Set();
    for (const key of incoming.searchParams.keys()) {
      if (!permitted.has(key) || incoming.searchParams.getAll(key).length !== 1)
        return reject(res,400,"auth_relay_query");
    }
    if(req.path==="/token" && !["password","refresh_token","pkce"].includes(incoming.searchParams.get("grant_type")))
      return reject(res,400,"auth_relay_query");
    if(incoming.searchParams.has("redirect_to")) {
      try {
        const redirect=new URL(incoming.searchParams.get("redirect_to"));
        if(redirect.origin!==res.locals.authRelayOrigin || redirect.username || redirect.password)
          return reject(res,400,"auth_relay_redirect");
      } catch {return reject(res,400,"auth_relay_redirect");}
    }
    if(incoming.searchParams.has("scope") && !["global","local","others"].includes(incoming.searchParams.get("scope")))
      return reject(res,400,"auth_relay_query");
    target.search=incoming.search;
    // Only headers needed by the Auth API, never browser cookies or SQL secrets.
    const headers={apikey:config.anonKey,Accept:"application/json"};
    const authorization=req.get("authorization");
    if(authorization) {
      if(authorization.length>16384 || !/^Bearer [A-Za-z0-9._-]+$/.test(authorization))
        return reject(res,400,"auth_relay_authorization");
      headers.Authorization=authorization;
    }
    const version=req.get("x-supabase-api-version");
    if(version && /^\d{4}-\d{2}-\d{2}$/.test(version)) headers["x-supabase-api-version"]=version;
    if(!["GET","HEAD"].includes(req.method) && req.body!==undefined) {
      if(!req.is("application/json") || !req.body || typeof req.body!=="object" || Array.isArray(req.body))
        return reject(res,400,"auth_relay_json");
      headers["Content-Type"]="application/json";
    }
    try {
      const response=await upstreamFetch(target,{
        method:req.method,headers,redirect:"error",signal:AbortSignal.timeout(15000),
        ...(req.body!==undefined && req.method!=="GET" ? {body:JSON.stringify(req.body)} : {}),
      });
      if(response.status===204) return res.status(204).end();
      const raw=await response.text();
      if(Buffer.byteLength(raw)>262144) return reject(res,502,"auth_relay_response");
      if(!raw) return res.status(response.status).end();
      // Pass only actual JSON Auth responses; reject HTML/proxy error pages.
      try {JSON.parse(raw)} catch {return reject(res,502,"auth_relay_response");}
      return res.status(response.status).type("application/json").send(raw);
    } catch {return reject(res,503,"auth_relay_unavailable");}
  });
  return router;
}
