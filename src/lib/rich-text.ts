// Links and colours of a school page. Formatted text is cleaned in shared/rich-text.js.

/** Basic safe URL check for public outbound links. */
export function safePublicUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return null;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Normalizes a hex brand colour. */
export function normalizeHexColour(raw: unknown, fallback: string): string {
  if (typeof raw === "string") {
    const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(raw.trim());
    if (m) {
      const v = m[1];
      const full = v.length === 3 ? v.split("").map((c) => c + c).join("") : v;
      return `#${full.toUpperCase()}`;
    }
  }
  return fallback;
}

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrastRatio(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
