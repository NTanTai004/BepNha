// Open Food Facts read-only product identification. A barcode is NEVER a lot date.
// API reference: https://openfoodfacts.github.io/documentation/docs/Product-Opener/v2/products/get-product-by-code/
// Returned metadata is a transient, editable suggestion. We don't import their product database.
const agent = "BepNha/1.0 (https://github.com/NTanTai004/BepNha)";
const productFields = "product_name,product_name_vi,brands,quantity";
const cache = new Map();
const TTL = 10 * 60 * 1000,
  maxCache = 256;
export const isValidGTIN = (code) => {
  if (
    typeof code !== "string" ||
    !/^\d+$/.test(code) ||
    ![8, 12, 13, 14].includes(code.length)
  )
    return false;
  const digits = [...code].map(Number);
  return (
    (digits
      .slice(0, -1)
      .reverse()
      .reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0) +
      digits.at(-1)) %
      10 ===
    0
  );
};
const clean = (s, n = 180) =>
  typeof s === "string"
    ? s
        .replace(/[\u0000-\u001F\u007F]/g, " ")
        .trim()
        .slice(0, n)
    : "";
export async function lookupOpenFoodFacts(
  code,
  { fetcher = fetch, now = Date.now, cacheEnabled = true } = {},
) {
  if (!isValidGTIN(code))
    return {
      found: false,
      barcode: code,
      reason: "invalid_gtin",
      actual_expiry_on: null,
      message: "Mã GTIN không hợp lệ. Kiểm tra lại hoặc nhập tay.",
    };
  const fresh = cacheEnabled && cache.get(code);
  if (fresh && fresh.expireAt > now()) return { ...fresh.answer };
  let answer;
  try {
    const url = new URL(
      "https://world.openfoodfacts.org/api/v2/product/" +
        encodeURIComponent(code) +
        ".json",
    );
    url.searchParams.set("fields", productFields);
    url.searchParams.set("lc", "vi");
    const response = await fetcher(url, {
      headers: { "User-Agent": agent, Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    });
    if (response.status === 404)
      answer = {
        found: false,
        barcode: code,
        reason: "not_found",
        actual_expiry_on: null,
        message: "Không tìm thấy sản phẩm; nhập tay và kiểm tra hạn trên nhãn.",
      };
    else if (!response.ok) throw Error("OFF temporarily unavailable");
    else {
      const data = await response.json();
      const name =
        clean(data?.product?.product_name_vi) ||
        clean(data?.product?.product_name);
      answer =
        data?.status === 1 && name
          ? {
              found: true,
              barcode: code,
              product_name: name,
              brand: clean(data.product.brands),
              package_label: clean(data.product.quantity, 60),
              food_id: null,
              package_quantity: null,
              package_unit_id: null,
              source_name: "Open Food Facts (dữ liệu cộng đồng, cần kiểm tra)",
              source_url: "https://world.openfoodfacts.org/product/" + code,
              actual_expiry_on: null,
              message:
                "Gợi ý tên sản phẩm; kiểm tra đúng nhãn rồi chọn thực phẩm, tự xác nhận lượng và hạn của từng lô.",
            }
          : {
              found: false,
              barcode: code,
              reason: "not_found",
              actual_expiry_on: null,
              message:
                "Không tìm thấy thông tin đủ rõ; nhập tay và kiểm tra hạn trên nhãn.",
            };
    }
    if (cacheEnabled) {
      if (cache.size >= maxCache) cache.delete(cache.keys().next().value);
      cache.set(code, { answer, expireAt: now() + TTL });
    }
    return { ...answer };
  } catch {
    return {
      found: false,
      barcode: code,
      reason: "provider_unavailable",
      actual_expiry_on: null,
      message:
        "Tra cứu bên ngoài tạm thời không khả dụng. Nhập tay hoặc đọc nhãn.",
    };
  }
}
