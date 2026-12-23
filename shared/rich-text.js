/**
 * The one cleaner for formatted text on school pages. The server uses it when a
 * school saves, the browser when it shows or edits, and
 * scripts/repair-page-text.mjs when it repairs text saved before this existed.
 *
 * Only simple formatting tags and http(s)/mailto links survive. Cleaning text
 * that is already clean changes nothing, however often it is saved.
 */

const ALLOWED = new Set(["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h2", "h3", "h4", "blockquote", "a"]);
/** Removed, but they separated lines, so their words must not run together. */
const LINE_TAGS = new Set(["div", "section", "article", "header", "footer", "h1", "h5", "h6", "table", "tr", "td", "th", "pre"]);

/** Formatted fields of a school page, by database column, with their longest length. */
export const RICH_FIELDS = {
  about_json: {
    fullDescription: 12000, history: 12000, foundingStory: 12000, mission: 4000, vision: 4000, coreValues: 4000,
    educationalPhilosophy: 12000, facilities: 5000, leadershipIntro: 6000, welcomeMessage: 8000,
  },
  admissions_profile_json: { intro: 5000, requirements: 5000, instructions: 6000 },
};

const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", copy: "©",
};
const NAMES = Object.keys(NAMED).join("|");
const ENTITY = new RegExp(`&(?:(${NAMES})|#(\\d{1,7})|#x([0-9a-f]{1,6}));`, "gi");
const OVER_ENCODED = new RegExp(`&(?:amp;)+(?=(?:${NAMES}|#\\d{1,7}|#x[0-9a-f]{1,6});)`, "gi");

/** Turns encoded characters into plain ones, one level only. */
function decode(text) {
  return text.replace(ENTITY, (whole, name, dec, hex) => {
    if (name) return NAMED[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  }).replace(/\u00a0/g, " ");
}

const encode = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Decoding first is what stops "&amp;" from becoming "&amp;amp;" at the next
// save. Encoding last is what keeps text from ever becoming a tag.
const cleanText = (text) => encode(decode(text));

function safeHref(attributes) {
  const m = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
  const url = decode(m ? m[1] || m[2] || m[3] || "" : "").trim();
  return /^(https?:|mailto:)/i.test(url) ? encode(url).replace(/"/g, "&quot;") : null;
}

/** The words of formatted text, without tags. */
export function textOfRich(value) {
  return decode(String(value ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

export function sanitizeRichText(input, maxLength = 12000) {
  if (typeof input !== "string") return "";
  let html = input;
  if (html.length > maxLength) html = html.slice(0, maxLength).replace(/<[^>]*$|&[#a-z0-9]{0,8}$/i, "");
  html = html.replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)[\s\S]*?<\/\1\s*>/gi, "");
  html = html.replace(/<!--[\s\S]*?-->/g, "");

  let out = "";
  let last = 0;
  let openLink = false;
  const tags = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g;
  let m;
  while ((m = tags.exec(html)) !== null) {
    out += cleanText(html.slice(last, m.index));
    last = m.index + m[0].length;
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (!ALLOWED.has(tag)) {
      if (LINE_TAGS.has(tag) && out && !/(?:<br>|<\/?(?:p|ul|ol|li|h[234]|blockquote)>)\s*$/.test(out)) out += "<br>";
    } else if (tag === "br") {
      if (!closing) out += "<br>";
    } else if (tag === "a") {
      if (openLink) { out += "</a>"; openLink = false; }
      const href = closing ? null : safeHref(m[3]);
      if (href) { out += `<a href="${href}" rel="noopener noreferrer nofollow" target="_blank">`; openLink = true; }
    } else {
      out += closing ? `</${tag}>` : `<${tag}>`;
    }
  }
  out += cleanText(html.slice(last));
  if (openLink) out += "</a>";
  return textOfRich(out) ? out.replace(/(?:\s|<br>)+$/, "").trim() : "";
}

/** Cleans every formatted field of one column. */
export function sanitizeFields(column, values) {
  return Object.fromEntries(Object.entries(RICH_FIELDS[column]).map(([field, max]) => [field, sanitizeRichText(values?.[field], max)]));
}

/** Undoes the repeated encoding of earlier saves: "&amp;amp;nbsp;" is a space again. */
export function repairRichText(value) {
  if (typeof value !== "string") return "";
  return sanitizeRichText(value.replace(OVER_ENCODED, "&"), Infinity);
}

/** True only for text that was encoded more than once. */
export function isOverEncoded(value) {
  return typeof value === "string" && value.search(OVER_ENCODED) >= 0;
}
