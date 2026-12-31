export type Row = Record<string, any>;
export type Config = {
  recipeWebEnabled?: boolean;
  authLocalRelay?: boolean;
  supabaseUrl: string | null;
  anonKey: string | null;
  demo: boolean;
  dataSource: string;
  geminiEnabled: boolean;
  chatProvider?: "gemini" | "ollama" | null;
  ollamaStatus?: "ready" | "ollama_disabled" | "ollama_cloud_guard" | "ollama_invalid_model";
  ollamaModel?: string | null;
  geminiStatus?: "ready" | "live_data_disabled" | "test_mode_disabled" | "missing_key";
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
export const today = (timeZone="Asia/Ho_Chi_Minh") =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone,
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
// Local, curated illustrative photos. Exact catalog/recipe names avoid
// showing an unrelated ingredient photograph for a custom dish.
const foodImages:Record<string,string>={
  "gạo trắng":"rice","gạo":"rice","thịt gà":"chicken","gà":"chicken",
  "thịt heo":"pork","thịt lợn":"pork","cá":"fish","cà rốt":"carrot",
  "carrot":"carrot","cà chua":"tomato","rau cải":"greens","cải xanh":"greens",
  "hành lá":"scallion","hành tây":"onion","tỏi":"garlic","trứng gà":"egg",
  "trứng":"egg","sữa tươi":"milk","sữa":"milk","dầu ăn":"oil","muối":"salt",
  "nước mắm":"fishsauce","đường":"sugar","nước":"water","chuối":"banana",
  "cơm gà rau củ":"meal","canh rau củ":"soup","trứng sốt cà chua":"eggtomato",
};
export const imageFor=(name:string)=>{
  const key=name.normalize("NFC").toLocaleLowerCase("vi").trim().replace(/\s+/g," ");
  return Object.hasOwn(foodImages,key)?foodImages[key]:null;
};
export const fileBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
