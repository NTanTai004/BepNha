import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { authMiddleware } from "./auth.mjs";
import { recipeWebEnabled } from "./recipe-web.mjs";
import { authRelayEnabled, createAuthRelay } from "./auth-relay.mjs";
import { routes } from "./routes.mjs";
import { geminiEnabled, geminiRuntimeStatus, ollamaRuntimeStatus, chatProvider } from "./ai-chat.mjs";
import { makeStorage } from "./storage.mjs";
import { errors, HttpError } from "./validation.mjs";
import { assertPublicAuthConfig, isVapidPublicKey } from "./security.mjs";
export function createApp({ db, config, localUsers, notify }) {
  if (localUsers && db.mode !== "local-test")
    throw Error("Test auth is forbidden with any live database");
  if (!localUsers && (config.supabaseUrl || config.anonKey || db.mode === "supabase"))
    assertPublicAuthConfig(config);
  // Free developer Gemini is restricted to the isolated demo database.
  // Never enable it on a real Auth/PostgreSQL connection, even with a client flag.
  config.geminiLiveDataDisabled = !localUsers || db.mode !== "local-test";
  if (config.geminiLiveDataDisabled) {
    config.geminiTestMode = false;
    config.geminiKey = null;
  }
  const app = express();
  app.disable("x-powered-by");
  const origin = config.supabaseUrl ? new URL(config.supabaseUrl).origin : null;
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'wasm-unsafe-eval'",
            "https://cdn.jsdelivr.net",
          ],
          styleSrc: ["'self'", "'unsafe-inline'"],
          connectSrc: [
            "'self'",
            ...(origin ? [origin] : []),
            "https://cdn.jsdelivr.net",
            "https://tessdata.projectnaptha.com",
            "https://storage.googleapis.com",
          ],
          imgSrc: ["'self'", "data:", "blob:"],
          workerSrc: ["'self'", "blob:", "https://cdn.jsdelivr.net"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: config.development ? null : [],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use((r, res, next) => {
    r.requestId = randomUUID();
    res.set("X-Request-ID", r.requestId);
    if (r.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    next();
  });
  app.use(
    "/api",
    rateLimit({
      windowMs: 60000,
      limit: 300,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: {
        error: {
          code: "RATE_LIMIT",
          message: "Quá nhiều yêu cầu, vui lòng thử lại.",
        },
      },
    }),
  );
  const relay = authRelayEnabled(config, localUsers);
  if (relay) app.use("/api/auth-relay", createAuthRelay(config));
  app.use(express.json({ limit: "6mb" }));
  app.get("/api/config", (r, res) =>
    res.json({
      recipeWebEnabled: recipeWebEnabled(config),
      authLocalRelay: relay,
      supabaseUrl: localUsers ? null : config.supabaseUrl ?? null,
      anonKey: localUsers ? null : config.anonKey ?? null,
      demo: Boolean(localUsers),
      dataSource: db.mode,
      geminiEnabled: geminiEnabled(config),
      geminiStatus: geminiRuntimeStatus(config),
      ollamaStatus: ollamaRuntimeStatus(config),
      chatProvider: chatProvider(config),
      ollamaModel: ollamaRuntimeStatus(config)==="ready" ? config.ollamaModel : null,
      pushEnabled: Boolean(config.pushConfigured && config.workerEnabled),
      vapidPublicKey: config.pushConfigured && isVapidPublicKey(config.vapidPublicKey)
        ? config.vapidPublicKey : null,
      attachmentEnabled: Boolean(makeStorage(config)),
      ...(localUsers
        ? {
            demoUsers: localUsers.map(({ token, email, user_metadata }) => ({
              token,
              email,
              name: user_metadata.display_name,
            })),
          }
        : {}),
    }),
  );
  app.get("/api/health", async (r, res) => {
    await db.tx((c) => c.query("SELECT 1"));
    res.json({ status: "ok", database: db.mode });
  });
  app.use(
    "/api/v1",
    authMiddleware(db, config, localUsers),
    routes(db, config, { notify, storage: makeStorage(config) }),
  );
  app.use("/api", (r, res, next) =>
    next(new HttpError(404, "Đường dẫn API không tồn tại.")),
  );
  const dir = resolve("dist");
  if (existsSync(dir)) {
    app.use(
      express.static(dir, {
        setHeaders: (res, path) => {
          if (/(?:index\.html|sw\.js|manifest\.webmanifest)$/.test(path))
            res.set("Cache-Control", "no-cache");
        },
      }),
    );
    app.get(/.*/, (r, res) => res.sendFile(resolve(dir, "index.html")));
  }
  app.use(errors);
  return app;
}
