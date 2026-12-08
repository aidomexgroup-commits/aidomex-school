const RESERVED = new Set(["www","api","admin","app","mail","ftp","aidomex","school","platform","support","status"]);

export function normalizeSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40) || "school";
}

export function isReserved(slug: string): boolean {
  return RESERVED.has(slug);
}

export function uniqueSuffix(base: string, exists: (s: string) => boolean): string {
  let slug = base;
  let i = 1;
  while (exists(slug)) slug = `${base}${i++}`;
  return slug;
}
