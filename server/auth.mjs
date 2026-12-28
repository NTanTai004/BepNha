import { all, one } from "./db.mjs";
import { HttpError } from "./validation.mjs";
export function authMiddleware(db, config, localUsers) {
  return async (req, res, next) => {
    try {
      const token = req.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
      if (!token || token.length > 8192)
        throw new HttpError(401, "Vui lòng đăng nhập.", "AUTH_REQUIRED");
      let auth;
      if (localUsers) {
        auth = localUsers.find((u) => u.token === token);
      } else {
        const result = await fetch(
          new URL("/auth/v1/user", config.supabaseUrl),
          {
            headers: {
              apikey: config.anonKey,
              Authorization: `Bearer ${token}`,
            },
            signal: AbortSignal.timeout(10000),
          },
        ).catch(() => {
          throw new HttpError(
            503,
            "Dịch vụ đăng nhập tạm thời không khả dụng.",
          );
        });
        if ([400, 401, 403].includes(result.status))
          throw new HttpError(401, "Phiên đăng nhập hết hạn.", "AUTH_REQUIRED");
        if (!result.ok)
          throw new HttpError(
            503,
            "Dịch vụ đăng nhập tạm thời không khả dụng.",
          );
        auth = await result.json();
      }
      if (!auth?.id)
        throw new HttpError(401, "Phiên đăng nhập hết hạn.", "AUTH_REQUIRED");
      if (!auth.email_confirmed_at)
        throw new HttpError(
          401,
          "Vui lòng xác minh địa chỉ email.",
          "EMAIL_NOT_VERIFIED",
        );
      req.auth = { id: auth.id, email: auth.email };
      req.actor = await db.tx(async (c) => {
        let actor = await one(
          c,
          "SELECT id,display_name,role,disabled_at FROM app_users WHERE auth_user_id=$1",
          [auth.id],
        );
        if (!actor) {
          const name =
            String(
              auth.user_metadata?.display_name ||
                auth.email?.split("@")[0] ||
                "Thành viên",
            )
              .trim()
              .slice(0, 120) || "Thành viên";
          const { id } = await one(c, "SELECT ensure_profile($1,$2) AS id", [
            auth.id,
            name,
          ]);
          actor = await one(
            c,
            "SELECT id,display_name,role,disabled_at FROM app_users WHERE id=$1",
            [id],
          );
        }
        if (!actor || actor.disabled_at)
          throw new HttpError(403, "Tài khoản không hoạt động.");
        return actor;
      });
      next();
    } catch (e) {
      next(e);
    }
  };
}
