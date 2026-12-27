export type Row = Record<string, any>;
export type Config = {
  supabaseUrl: string | null;
  anonKey: string | null;
  demo: boolean;
  dataSource: string;
  geminiEnabled: boolean;
  pushEnabled: boolean;
  vapidPublicKey: string | null;
  attachmentEnabled: boolean;
  demoUsers?: { token: string; email: string; name: string }[];
};
export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
export function createApi(token: string) {
  return async <T = any>(
    path: string,
    opts: { method?: string; body?: any; key?: string } = {},
  ): Promise<T> => {
    const response = await fetch("/api/v1" + path, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(opts.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
        ...(opts.key ? { "Idempotency-Key": opts.key } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(
        payload?.error?.message ?? "Không thể kết nối Bếp Nhà.",
        payload?.error?.code ?? "UNKNOWN",
        response.status,
      );
    return payload as T;
  };
}
export type Api = ReturnType<typeof createApi>;
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export const plusDays = (d: string, n: number) => {
  const date = new Date(`${d}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
export const dayLabel = (d: string) =>
  d
    ? new Intl.DateTimeFormat("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(d.slice(0, 10) + "T12:00:00Z"))
    : "Chưa rõ";
export const number = (v: any) =>
  Number(v ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 3 });
export const money = (v: any) =>
  Number(v ?? 0).toLocaleString("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  });
export const goals = [
  ["use_soon", "Dùng thực phẩm gần mốc"],
  ["no_purchase", "Nấu ngay, không cần mua thêm"],
  ["quick", "Nấu nhanh"],
  ["budget", "Tiết kiệm"],
  ["taste", "Theo khẩu vị"],
];
export const slotNames: Record<string, string> = {
  breakfast: "Bữa sáng",
  lunch: "Bữa trưa",
  dinner: "Bữa tối",
};
export const imageFor = (name: string) => {
  const n = name.toLowerCase();
  return n.includes("trứng sốt")
    ? "eggtomato"
    : n.includes("cơm gà")
      ? "meal"
      : n.includes("canh")
        ? "soup"
        : n.includes("gạo")
          ? "rice"
          : n.includes("trứng")
            ? "egg"
            : n.includes("cà rốt")
              ? "carrot"
              : n.includes("cà chua")
                ? "tomato"
                : n.includes("gà")
                  ? "chicken"
                  : n.includes("rau")
                    ? "greens"
                    : null;
};
export const fileBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
