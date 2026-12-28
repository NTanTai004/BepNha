import { createHash } from "node:crypto";

/** Only credentials designed to be published may reach /api/config. */
export function isPublicSupabaseKey(key) {
  if (typeof key !== "string" || key.length > 8192) return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3 || parts.some(p => !/^[A-Za-z0-9_-]+$/.test(p))) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role === "anon";
  } catch { return false; }
}

export function assertPublicAuthConfig(config) {
  if (!isPublicSupabaseKey(config.anonKey))
    throw Error("SUPABASE_ANON_KEY must be a public publishable or legacy anon key");
  let url;
  try { url = new URL(config.supabaseUrl); } catch { throw Error("Invalid SUPABASE_URL"); }
  if (["your-project.supabase.co", "project-ref.supabase.co", "your-project-ref.supabase.co"].includes(url.hostname))
    throw Error("SUPABASE_URL is still the example; enter the actual Project URL from Supabase");
  const local = config.development && url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || url.username || url.password ||
      url.search || url.hash || url.pathname !== "/")
    throw Error("SUPABASE_URL must be a HTTPS origin");
}

/** VAPID private keys are 32 bytes; never expose them as a mistaken public key. */
export function isVapidPublicKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const bytes = Buffer.from(value, "base64url");
  return bytes.length === 65 && bytes[0] === 4;
}

/** Validate both the registration input and destinations already stored in SQL. */
export function isAllowedPushEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const u = new URL(value);
    const hosts = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
    return u.protocol === "https:" && !u.port && !u.username && !u.password && !u.hash &&
      hosts.some(h => u.hostname === h || (h === "web.push.apple.com" && u.hostname.endsWith("." + h)));
  } catch { return false; }
}

/** Repeated registrations from the same account+endpoint have the same opaque UUID.
 * Never look up or return another account's endpoint or transfer its subscription.
 */
export function pushRegistrationId(actorId, endpoint) {
  const raw = createHash("sha256").update("bepnha-push-v1\0").update(actorId)
    .update("\0").update(endpoint).digest().subarray(0,16);
  raw[6] = (raw[6] & 0x0f) | 0x50;
  raw[8] = (raw[8] & 0x3f) | 0x80;
  const s = raw.toString("hex");
  return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join("-");
}
