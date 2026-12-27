/** Conservative on-device OCR receipt suggestions. Every result is a draft, never a stock mutation. */
export type ReceiptSuggestion = {
  food_id: string;
  quantity_input?: string;
  input_unit_id?: string;
  total_price?: string;
  raw_name?: string;
};
type ReceiptFood = {
  id: string;
  name: string;
  dimension?: string;
  unit_symbol?: string;
  base_unit_id?: string;
};
type ReceiptUnit = { id: string; symbol: string; dimension: string };
export type ReceiptCatalog = { foods: ReceiptFood[]; units: ReceiptUnit[] };
const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d");
const compact = (value: string) => normalize(value).replace(/[^a-z0-9]/g, "");
const unitAliases: Record<string, string> = {
  g: "g",
  gram: "g",
  gr: "g",
  kg: "kg",
  kilogram: "kg",
  mg: "mg",
  ml: "ml",
  l: "l",
  lit: "l",
  liter: "l",
  qua: "quả",
  cai: "cái",
};
const unitPattern = "kilogram|gram|liter|lit|kg|mg|ml|gr|qua|cai|g|l";
function quantityText(raw: string): string | undefined {
  // Thousands separators vs 3-digit decimals are ambiguous. Preserve only clear decimals
  // (or fractional zero-leading quantities such as 0,250 kg); then let user confirm.
  if (/[.,]\d{3,}$/.test(raw) && !/^0[.,]/.test(raw)) return undefined;
  const value = Number(raw.replace(",", "."));
  if (!Number.isFinite(value) || value <= 0 || value > 999999999)
    return undefined;
  return String(value);
}
function priceText(raw: string): string | undefined {
  let line = raw
    .trim()
    .replace(/^[|;:\s]+/, "")
    .replace(/(?:\s*(?:vnd|vnđ|đ|d|dong))\s*$/i, "")
    .trim();
  // Single trailing amount only. Do not guess line price if unit price and total both appear,
  // do not assume a short bare amount is currency. Accept Vietnamese thousands grouping.
  if (!/^(?:[1-9]\d{0,2}(?:[., ]\d{3})+|[1-9]\d{3,}|0)$/.test(line))
    return undefined;
  const value = Number(line.replace(/[., ]/g, ""));
  return Number.isSafeInteger(value) && value >= 0 && value <= 1e12
    ? String(value)
    : undefined;
}
export function parseReceipt(
  text: string,
  catalog: ReceiptCatalog,
): ReceiptSuggestion[] {
  const foods = catalog.foods
    .map((f) => ({ ...f, key: compact(f.name) }))
    .filter((f) => f.key.length >= 3)
    .sort((a, b) => b.key.length - a.key.length);
  const result: ReceiptSuggestion[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = normalize(raw).trim();
    if (
      !line ||
      /^(?:tong\s*cong|tong\s*tien|thanh\s*toan|tien\s*khach|tien\s*thua|hoa\s*don|ma\s*hang)\b/.test(
        line,
      )
    )
      continue;
    const key = compact(line);
    const candidate = foods.find((f) => key.includes(f.key));
    if (!candidate) continue;
    // One unambiguous catalog match per item line; a longer name supersedes its substring,
    // but distinct foods on one OCR line are left for manual entry rather than misassigned.
    if (
      foods.some(
        (f) =>
          f.id !== candidate.id &&
          key.includes(f.key) &&
          !candidate.key.includes(f.key),
      )
    )
      continue;
    const suggestion: ReceiptSuggestion = {
      food_id: candidate.id,
      raw_name: raw.trim().slice(0, 200),
    };
    const quantities = [
      ...line.matchAll(
        new RegExp(
          "(?:^|[^a-z0-9])([0-9]+(?:[.,][0-9]+)?)\\s*(" +
            unitPattern +
            ")(?![a-z])",
          "g",
        ),
      ),
    ];
    if (quantities.length === 1) {
      const match = quantities[0],
        symbol = unitAliases[match[2]],
        qty = quantityText(match[1]);
      const unit = catalog.units.find(
        (u) =>
          u.symbol === symbol &&
          (!candidate.dimension || u.dimension === candidate.dimension),
      );
      // Suppress quantity if its dimension disagrees or OCR failed to read it.
      if (qty && unit) {
        suggestion.quantity_input = qty;
        suggestion.input_unit_id = unit.id;
        const trailing = line.slice((match.index ?? 0) + match[0].length);
        // Only one unambiguous terminal monetary amount, always subject to user review.
        const price = priceText(trailing);
        if (price !== undefined) suggestion.total_price = price;
      }
    }
    result.push(suggestion);
  }
  return result;
}
