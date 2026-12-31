import dotenv from "dotenv";
// No dotenv output. .env.database and .env.local are never exposed in frontend bundles.
for (const path of [".env", ".env.database", ".env.local"])
  dotenv.config({ path, quiet: true });
export function getConfig() {
  return {
    recipeWebEnabled: process.env.RECIPE_WEB_ENABLED !== "0",
    authLocalRelay: process.env.AUTH_LOCAL_RELAY === "1",
    port: Number(process.env.PORT ?? 3000),
    host: process.env.HOST ?? "127.0.0.1",
    supabaseUrl: process.env.SUPABASE_URL,
    anonKey:
      process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY,
    databaseUrl: process.env.DATABASE_URL,
    setRole: process.env.DATABASE_SET_ROLE,
    workerUrl: process.env.WORKER_DATABASE_URL,
    workerRole: process.env.WORKER_DATABASE_SET_ROLE,
    geminiKey: process.env.GEMINI_API_KEY,
    geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
    // Google Developer API terms are narrower than a general family product.
    // Enable only controlled, loopback developer tests with synthetic data.
    geminiTestMode: process.env.GEMINI_TEST_MODE === "1" &&
      process.env.NODE_ENV !== "production" &&
      ["127.0.0.1","localhost","::1"].includes(process.env.HOST ?? "127.0.0.1"),
    // Use a loopback, installed, open-weight model only. Operator starts
    // Ollama with cloud features disabled; never configure an external URL here.
    ollamaLocalEnabled: process.env.OLLAMA_ENABLED === "1",
    ollamaNoCloud: process.env.OLLAMA_NO_CLOUD === "1",
    ollamaModel: process.env.OLLAMA_MODEL ?? "qwen3:4b-instruct",
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY,
    vapidSubject: process.env.VAPID_SUBJECT,
    storageDir: process.env.STORAGE_DIRECTORY,
    storageKey: process.env.SUPABASE_STORAGE_SERVICE_KEY,
    storageBucket: process.env.SUPABASE_STORAGE_BUCKET,
  };
}
