// Client-side safe rendering for server-sanitized rich text. This is a second
// guard for content that is still being edited in the live preview.
const ALLOWED = new Set(["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h2", "h3", "h4", "blockquote", "a"]);

export function safeHtml(input: unknown): string {
  if (typeof input !== "string") return "";
  let html = input.slice(0, 20000);
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)[\s\S]*?<\/\1\s*>/gi, "");
  html = html.replace(/<!--[\s\S]*?-->/g, "");
  let out = "";
  let last = 0;
  const re = /<\/?([a-zA-Z0-9]+)([^>]*)>/g;
  let m: RegExpExecArray | null;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  while ((m = re.exec(html)) !== null) {
    out += esc(html.slice(last, m.index));
    last = m.index + m[0].length;
    const closing = m[0].startsWith("</");
    const tag = m[1].toLowerCase();
    if (!ALLOWED.has(tag)) continue;
    if (closing) {
      if (tag !== "br") out += `</${tag}>`;
      continue;
    }
    if (tag === "br") { out += "<br>"; continue; }
    if (tag === "a") {
      const hm = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[2] || "");
      const href = (hm ? hm[1] || hm[2] || hm[3] || "" : "").trim().replace(/&amp;/g, "&");
      if (/^(https?:|mailto:)/i.test(href)) out += `<a href="${esc(href)}" rel="noopener noreferrer nofollow" target="_blank">`;
      else out += "<a>";
      continue;
    }
    out += `<${tag}>`;
  }
  out += esc(html.slice(last));
  return out.replace(/<a>(.*?)<\/a>/gi, "$1");
}

export function lines(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
  return String(value || "").split("\n").map((s) => s.trim()).filter(Boolean);
}

export function textOfRich(value: unknown): string {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
