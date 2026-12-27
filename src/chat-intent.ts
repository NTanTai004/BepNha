/** Conservative local Vietnamese intent parser. Applies only explicit counts/time and common goal phrases. Users can change all controls. */
export function parseChatIntent(text: string) {
  const n = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d");
  const goals: [RegExp, string][] = [
    [/khong\s+(?:can\s+)?mua\s*(?:them|gi)|du\s+nguyen\s+lieu/, "no_purchase"],
    [
      /gan\s+(?:het\s+han|moc)|sap\s+(?:het\s+han|den\s+han)|dung\s+(?:truoc|som)/,
      "use_soon",
    ],
    [/tiet\s+kiem|re\s+tien|chi\s+phi/, "budget"],
    [/nau\s+nhanh|nhanh\s+gon/, "quick"],
    [/khau\s+vi|so\s+thich/, "taste"],
  ];
  const goal = goals.find(([pattern]) => pattern.test(n))?.[1];
  const servingsMatch = n.match(
    /(?:^|\s)(\d{1,2})\s*(?:nguoi|phan)(?:\s|[.,?!]|$)/,
  );
  const minuteMatch = n.match(/(?:^|\s)(\d{1,3})\s*phut(?:\s|[.,?!]|$)/);
  const servings = servingsMatch ? Number(servingsMatch[1]) : undefined;
  const maxMinutes = minuteMatch ? Number(minuteMatch[1]) : undefined;
  return {
    goal,
    ...(servings && servings <= 100 ? { servings } : {}),
    ...(maxMinutes && maxMinutes <= 720 ? { maxMinutes } : {}),
  };
}
