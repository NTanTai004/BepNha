import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { Server } from "socket.io";
import { getConfig } from "./config.mjs";
import { createApp } from "./app.mjs";
import { localDb, liveDb, one } from "./db.mjs";
import { startWorker, enqueueChatNotification, configureVapid } from "./worker.mjs";
import { authMiddleware } from "./auth.mjs";
import { uuid } from "./validation.mjs";
import { assertPublicAuthConfig } from "./security.mjs";
const config = getConfig();
const demo =
  process.env.BEPNHA_LOCAL_DEMO === "1" || process.env.LOCAL_TEST_MODE === "1";
if (demo && process.env.NODE_ENV === "production")
  throw Error("Local demo disabled in production");
if (demo && !["127.0.0.1", "localhost", "::1"].includes(config.host))
  throw Error("Local demo can only bind to loopback");
let localUsers;
let db,
  workerDb,
  stopWorker = () => {};
if (demo) {
  config.supabaseUrl = null;
  config.anonKey = null;
  if (!config.geminiTestMode) config.geminiKey = null;
  config.vapidPrivateKey = null;
  config.vapidPublicKey = null;
  config.storageKey = null;
  config.development = true;
  config.storageDir = "private-data/local-demo";
  localUsers = ["Chủ bếp", "Thành viên thử", "Người xem thử"].map(
    (display_name, i) => ({
      id: `90000000-0000-4000-8000-00000000000${i + 1}`,
      email: `demo${i + 1}@example.test`,
      token: randomBytes(32).toString("base64url"),
      email_confirmed_at: new Date().toISOString(),
      user_metadata: { display_name },
    }),
  );
  db = await localDb({ authUsers: localUsers });
  workerDb = { tx: (fn) => db.tx(fn, "bep_nha_worker") };
} else {
  try {
    assertPublicAuthConfig(config);
  } catch (e) {
    console.error("Cấu hình Supabase chưa hợp lệ. Hãy chạy npm run check:config.", e.message);
    process.exit(1);
  }
  try {
    db = await liveDb(config.databaseUrl, config.setRole);
    try {
      const version = await db.tx(c => one(c, "SELECT schema_version_v15() AS version"));
      if (version?.version !== 15) throw Error("Unexpected schema version");
    } catch {
      await db.close();
      throw Object.assign(Error("Database schema v1.5 migration is required"), { code: "SCHEMA_V15_REQUIRED" });
    }
    try {
      const features = await db.tx(c => one(c, "SELECT schema_chat_recall_v15() AS version, to_regprocedure('bep_nha.archive_ai_conversation(uuid,uuid,uuid,boolean)') IS NOT NULL AS ai_archive"));
      if (features?.version !== 14 || !features.ai_archive) throw Error("Chat feature migration required");
    } catch {
      await db.close();
      throw Object.assign(Error("Chat update migrations required"), { code: "CHAT_SCHEMA_REQUIRED" });
    }
  } catch (e) {
    console.error(
      "Không thể kết nối PostgreSQL bằng tài khoản backend hạn chế. Kiểm tra cấu hình/TLS/quyền và mạng.",
      e.code ?? "DATABASE_INIT",
    );
    if (["SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"].includes(e.code))
      console.error("Tải CA chính thức của Supabase, lưu vào thư mục dự án và đặt DATABASE_CA_FILE. Không tắt TLS.");
    if (["ENOTFOUND", "EAI_AGAIN", "DATABASE_PLACEHOLDER"].includes(e.code))
      console.error("Kiểm tra host Session pooler chính xác (Connect → Direct → Session pooler), rồi chạy npm run check:config.");
    if (e.code === "SCHEMA_V15_REQUIRED")
      console.error("CSDL chưa nâng lên v1.5. Nếu đã dùng v1.2–v1.4, chỉ chạy database/12_v15_spaces.sql theo README, không chạy lại 01–11.");
    if (e.code === "CHAT_SCHEMA_REQUIRED")
      console.error("Cần migration 13_v15_ai_archive.sql và 14_v15_chat_recall.sql cho bản cập nhật chat. Không chạy lại 01–12.");
    if (e.code === "28P01")
      console.error("Kiểm tra mật khẩu login SQL giới hạn và percent-encode nếu có ký tự đặc biệt; không dùng postgres.");
    process.exit(1);
  }
  if (config.workerUrl)
    try {
      workerDb = await liveDb(config.workerUrl, config.workerRole, "worker");
    } catch (e) {
      console.warn(
        "Không thể khởi động worker thông báo; API vẫn hoạt động, nhưng chưa có lịch nhắc tự động.",
        e.code ?? "WORKER_INIT",
      );
    }
}
config.workerEnabled = Boolean(workerDb);
config.pushConfigured = Boolean(workerDb) && configureVapid(config);
let io;
const auth = authMiddleware(db, config, localUsers);
const authenticate = (socket) =>
  new Promise((resolve, reject) => {
    const req = {
      get: (key) =>
        key === "Authorization"
          ? `Bearer ${socket.handshake.auth?.token ?? ""}`
          : undefined,
    };
    auth(req, {}, (e) => (e ? reject(e) : resolve(req.actor)));
  });
const notify = (space, message) => {
  if (workerDb && message)
    void enqueueChatNotification(
      workerDb,
      space,
      message.room_id,
      message.message_id,
    ).catch((e) =>
      console.warn("Chat notification unavailable:", e.code ?? e.name),
    );
  void (async () => {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.space !== space) continue;
      try {
        const actor = await authenticate(socket);
        await db.tx((c) =>
          c.query("SELECT require_member($1,$2,false)", [space, actor.id]),
        );
        socket.emit("chat:refresh");
      } catch {
        socket.data.space = null;
        socket.emit("chat:access-revoked");
      }
    }
  })();
};
const app = createApp({ db, config, localUsers, notify });
const server = createServer(app);
io = new Server(server, { maxHttpBufferSize: 4096 });
io.use((socket, next) => {
  authenticate(socket)
    .then((actor) => {
      socket.data.actor = actor.id;
      next();
    })
    .catch(() => next(Error("Unauthorized")));
});
io.on("connection", (socket) => {
  socket.on("chat:subscribe", async (space, ack) => {
    try {
      const id = uuid.parse(space),
        actor = await authenticate(socket);
      await db.tx((c) =>
        c.query("SELECT require_member($1,$2,false)", [id, actor.id]),
      );
      socket.data.space = id;
      if (typeof ack === "function") ack({ ok: true });
    } catch {
      socket.data.space = null;
      if (typeof ack === "function") ack({ ok: false });
    }
  });
});
server.listen(config.port, config.host, () =>
  console.log(`Bếp Nhà: http://${config.host}:${config.port} (${db.mode})`),
);
if (workerDb) stopWorker = startWorker(workerDb, config);
async function close() {
  stopWorker();
  io.close();
  server.close();
  if (workerDb?.close && workerDb !== db) await workerDb.close();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
