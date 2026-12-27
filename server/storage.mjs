import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { HttpError } from "./validation.mjs";
function check(image) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image.data))
    throw new HttpError(422, "Ảnh không đúng định dạng.");
  const bytes = Buffer.from(image.data, "base64");
  if (bytes.length > 4 * 1024 * 1024 || bytes.length < 12)
    throw new HttpError(422, "Ảnh tối đa 4 MB.");
  const kind = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    ? "image/jpeg"
    : bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      ? "image/png"
      : bytes.subarray(0, 4).toString() === "RIFF" &&
          bytes.subarray(8, 12).toString() === "WEBP"
        ? "image/webp"
        : null;
  if (kind !== image.mime_type)
    throw new HttpError(422, "Nội dung ảnh không khớp định dạng.");
  return bytes;
}
export function makeStorage(config) {
  const root = config.storageDir ? resolve(config.storageDir) : null;
  const supabase =
    config.storageKey && config.supabaseUrl && config.storageBucket;
  if (!root && !supabase) return null;
  const filePath = (key) => {
    const p = resolve(root, key);
    if (!p.startsWith(root + sep))
      throw new HttpError(404, "Tệp không hợp lệ.");
    return p;
  };
  const url = (key) =>
    new URL(
      `/storage/v1/object/${encodeURIComponent(config.storageBucket)}/${key.split("/").map(encodeURIComponent).join("/")}`,
      config.supabaseUrl,
    );
  const headers = {
    Authorization: `Bearer ${config.storageKey}`,
    apikey: config.storageKey,
  };
  return {
    async store(space, actor, key, image) {
      const bytes = check(image);
      const ext = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/webp": "webp",
      }[image.mime_type];
      const object_key = `${space}/${actor}/${key}.${ext}`;
      if (supabase) {
        const resp = await fetch(url(object_key), {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": image.mime_type,
            "x-upsert": "false",
          },
          body: bytes,
          signal: AbortSignal.timeout(15000),
        });
        if (!resp.ok) {
          if (resp.status !== 409 && resp.status !== 400)
            throw new HttpError(503, "Không thể lưu ảnh.");
          const existing = await this.read(object_key);
          if (!existing.equals(bytes))
            throw new HttpError(409, "Khóa ảnh đã dùng cho nội dung khác.");
        }
      } else {
        const path = filePath(object_key);
        await mkdir(resolve(path, ".."), { recursive: true, mode: 0o700 });
        try {
          await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
        } catch (e) {
          if (e.code !== "EEXIST" || !(await readFile(path)).equals(bytes))
            throw new HttpError(
              409,
              "Không thể lưu ảnh hoặc khóa ảnh đã dùng.",
            );
        }
      }
      return { object_key, mime_type: image.mime_type, bytes: bytes.length };
    },
    async read(key) {
      if (supabase) {
        const res = await fetch(
          new URL(
            `/storage/v1/object/authenticated/${encodeURIComponent(config.storageBucket)}/${key.split("/").map(encodeURIComponent).join("/")}`,
            config.supabaseUrl,
          ),
          { headers, signal: AbortSignal.timeout(15000) },
        );
        if (!res.ok) throw new HttpError(404, "Không tìm thấy ảnh.");
        return Buffer.from(await res.arrayBuffer());
      }
      return readFile(filePath(key)).catch(() => {
        throw new HttpError(404, "Không tìm thấy ảnh.");
      });
    },
  };
}
