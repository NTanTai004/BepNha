/** Only suggest a complete calendar date explicitly labeled as expiry. Never treat best-before, manufacture or dates without a label as expiry. */
export function parseLabelExpiry(raw: string): string | null {
  const text = raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
  const candidates = new Set<string>();
  const dates = [
    ...text.matchAll(
      /(?:\bhsd\b|\bexp(?:iry|iration)?\b|\bhan\s+su\s+dung\b)\s*[:.\-]?\s*((?:\d{4}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2})|(?:\d{1,2}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{4}))(?!\d)/g,
    ),
  ];
  for (const match of dates) {
    const parts = match[1].split(/\s*[-/.]\s*/);
    const [year, month, day] =
      parts[0].length === 4 ? parts : [parts[2], parts[1], parts[0]];
    const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    try {
      const parsed = new Date(iso);
      if (
        parsed.toISOString().slice(0, 10) === iso &&
        Number(year) >= 1900 &&
        Number(year) <= 2199
      )
        candidates.add(iso);
    } catch {
      /* invalid date */
    }
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}
