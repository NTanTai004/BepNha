import { z } from "zod";
export const uuid = z.string().uuid();
export const text = (max = 200) => z.string().trim().min(1).max(max);
export const qty = z.coerce
  .number()
  .finite()
  .positive()
  .max(999999999)
  .refine(
    (n) => Math.abs(n * 1e6 - Math.round(n * 1e6)) < 1e-3,
    "Tối đa 6 chữ số thập phân",
  );
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    try {
      return new Date(d).toISOString().slice(0, 10) === d;
    } catch {
      return false;
    }
  }, "Ngày không hợp lệ");
export const nullable = (s) => s.nullish();
export const id = (r, key = "id") => uuid.parse(r.params[key]);
export const schema = (r, s) => s.parse(r.body);
export const requestKey = (r) =>
  uuid.parse(r.get("Idempotency-Key") ?? r.body?.request_key);
export class HttpError extends Error {
  constructor(status, message, code = "REQUEST_FAILED") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const must = (v, status = 404, msg = "Không tìm thấy dữ liệu.") => {
  if (!v) throw new HttpError(status, msg);
  return v;
};
export function errors(e, req, res, next) {
  if (res.headersSent) return next(e);
  // Express/body-parser errors must not become 500 or expose the submitted body.
  if (e.type === "entity.parse.failed" || e.type === "request.size.invalid")
    return res.status(400).json({ error: { code: "INVALID_JSON", message: "Nội dung JSON không hợp lệ." }, requestId: req.requestId });
  if (e.type === "entity.too.large")
    return res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Dữ liệu gửi lên quá lớn." }, requestId: req.requestId });
  if (e.type === "encoding.unsupported" || e.type === "charset.unsupported")
    return res.status(415).json({ error: { code: "UNSUPPORTED_ENCODING", message: "Định dạng dữ liệu không hỗ trợ." }, requestId: req.requestId });
  if (e instanceof z.ZodError)
    return res
      .status(422)
      .json({
        error: {
          code: "VALIDATION",
          message: "Dữ liệu chưa hợp lệ.",
          fields: e.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        requestId: req.requestId,
      });
  if (e instanceof HttpError)
    return res
      .status(e.status)
      .json({
        error: { code: e.code, message: e.message },
        requestId: req.requestId,
      });
  const msg = String(e.message ?? "");
  const key = (msg.match(/^[A-Z][A-Z0-9_]+/) ?? [])[0] ?? "DATABASE_ERROR";
  if (e.code === "42501")
    return res
      .status(403)
      .json({
        error: {
          code: "FORBIDDEN",
          message: "Bạn không có quyền truy cập hoặc sửa dữ liệu này.",
        },
        requestId: req.requestId,
      });
  if (msg.startsWith("INSUFFICIENT_STOCK"))
    return res
      .status(409)
      .json({
        error: {
          code: "INSUFFICIENT_STOCK",
          message:
            "Không đủ nguyên liệu trong kho đủ điều kiện. Không có thay đổi nào được lưu.",
        },
        requestId: req.requestId,
      });
  if (key === "OWNED_SPACE_ALREADY_EXISTS")
    return res.status(409).json({
      error: {
        code: key,
        message: "Mỗi tài khoản chỉ có thể sở hữu một không gian hoạt động. Hãy xóa không gian đã sở hữu trước khi tạo mới.",
      }, requestId: req.requestId,
    });
  if (/STALE|CONFLICT|ALREADY|IMPORTED/.test(key) || e.code === "23505")
    return res
      .status(409)
      .json({
        error: {
          code: key,
          message:
            "Dữ liệu đã thay đổi hoặc yêu cầu đã được xử lý; hãy tải lại.",
        },
        requestId: req.requestId,
      });
  if (/^22|^23|^P0001/.test(String(e.code)))
    return res
      .status(422)
      .json({
        error: {
          code: key,
          message:
            "Thao tác không đáp ứng quy tắc nghiệp vụ. Hãy kiểm tra thông tin đã nhập.",
        },
        requestId: req.requestId,
      });
  console.error("Request failed", req.requestId, e.code ?? e.name);
  return res
    .status(500)
    .json({
      error: {
        code: "SERVER_ERROR",
        message: "Không thể hoàn tất yêu cầu. Thử lại sau.",
      },
      requestId: req.requestId,
    });
}
