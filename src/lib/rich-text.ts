// Small, dependency-free HTML sanitizer for institution profile rich text.
// It allows only simple formatting tags and safe link schemes. Everything else
// is removed, including scripts, event handlers, styles and embedded objects.

const ALLOWED_TAGS = new Set([
  "p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h2", "h3", "h4", "blockquote", "a",
]);

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function safeHref(raw: string): string | null {
  const url = raw.trim().replace(/&amp;/g, "&");
  if (/^(https?:|mailto:)/i.test(url)) return url;
  return null;
}

/** Sanitizes untrusted rich text to a small safe HTML allowlist. */
export function sanitizeRichText(input: unknown, maxLength = 12000): string {
  if (typeof input !== "string") return "";
  let html = input.slice(0, maxLength);
  // Remove dangerous container blocks with their content.
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)[\s\S]*?<\/\1\s*>/gi, "");
  html = html.replace(/<!--[\s\S]*?-->/g, "");

  let out = "";
  const tagRe = /<\/?([a-zA-Z0-9]+)([^>]*)>/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html)) !== null) {
    out += escapeHtml(html.slice(last, match.index));
    last = match.index + match[0].length;
    const closing = match[0].startsWith("</");
    const tag = match[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (closing) {
      if (tag !== "br") out += `</${tag}>`;
      continue;
    }
    if (tag === "br") {
      out += "<br>";
      continue;
    }
    if (tag === "a") {
      const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[2] || "");
      const href = safeHref(hrefMatch ? hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || "" : "");
      out += href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer nofollow" target="_blank">` : "<a>";
      continue;
    }
    out += `<${tag}>`;
  }
  out += escapeHtml(html.slice(last));
  return out.replace(/<a>(.*?)<\/a>/gi, "$1").trim();
}

/** Converts sanitized rich text to a short plain-text summary. */
export function plainText(input: unknown, maxLength = 300): string {
  const text = sanitizeRichText(input, 12000).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return text.slice(0, maxLength);
}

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
