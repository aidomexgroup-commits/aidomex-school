// Minimal RFC 5322 / MIME reader for Cloudflare Email Routing deliveries.
//
// It handles the shapes that real school correspondence uses: folded headers,
// single-part text, multipart/alternative, multipart/mixed with attachments,
// base64 and quoted-printable. It never evaluates or rewrites message content;
// HTML is stored verbatim and is rendered as text unless a caller sanitises it.

export type MimeAttachment = {
  filename: string;
  contentType: string;
  contentId: string | null;
  bytes: Uint8Array;
  inline: boolean;
};

export type ParsedEmail = {
  headers: Record<string, string>;
  subject: string;
  fromAddress: string;
  fromName: string | null;
  to: string[];
  cc: string[];
  rfcMessageId: string | null;
  inReplyTo: string | null;
  references: string[];
  text: string;
  html: string | null;
  attachments: MimeAttachment[];
};

type Part = { headers: Record<string, string>; body: string; raw: string };

const MAX_PARTS = 50;

function splitHeadBody(raw: string): { head: string; body: string } {
  const idx = raw.search(/\r?\n\r?\n/);
  if (idx === -1) return { head: raw, body: "" };
  const match = /\r?\n\r?\n/.exec(raw)!;
  return { head: raw.slice(0, idx), body: raw.slice(idx + match[0].length) };
}

export function parseHeaders(head: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const lines = head.split(/\r?\n/);
  let current = "";
  for (const line of lines) {
    if (/^[ \t]/.test(line) && current) {
      headers[current] = `${headers[current]} ${line.trim()}`;
      continue;
    }
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    current = line.slice(0, idx).trim().toLowerCase();
    headers[current] = line.slice(idx + 1).trim();
  }
  return headers;
}

function decodeQuotedPrintable(input: string): Uint8Array {
  const withoutSoftBreaks = input.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < withoutSoftBreaks.length; i++) {
    const ch = withoutSoftBreaks[i];
    if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(withoutSoftBreaks.slice(i + 1, i + 3))) {
      out.push(parseInt(withoutSoftBreaks.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      out.push(ch.charCodeAt(0) & 0xff);
    }
  }
  return new Uint8Array(out);
}

function decodeBase64(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, "");
  try {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return new Uint8Array();
  }
}

function decodeTransfer(body: string, encoding: string | undefined, charset?: string): Uint8Array {
  const enc = (encoding || "").toLowerCase();
  const bytes =
    enc === "base64" ? decodeBase64(body) : enc === "quoted-printable" ? decodeQuotedPrintable(body) : utf8Bytes(body);
  if (charset && !/^utf-?8$/i.test(charset)) return bytes;
  return bytes;
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function bytesToText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return "";
  }
}

function parseContentType(value: string | undefined): { type: string; params: Record<string, string> } {
  if (!value) return { type: "text/plain", params: {} };
  const [type, ...rest] = value.split(";").map((s) => s.trim());
  const params: Record<string, string> = {};
  for (const segment of rest) {
    const idx = segment.indexOf("=");
    if (idx === -1) continue;
    const key = segment.slice(0, idx).trim().toLowerCase();
    let val = segment.slice(idx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    params[key] = val;
  }
  return { type: type.toLowerCase(), params };
}

function decodeHeaderValue(value: string | undefined): string {
  if (!value) return "";
  // =?charset?B?base64?= and =?charset?Q?quoted?=
  return value.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_all, charset: string, enc: string, data: string) => {
    const bytes = enc.toUpperCase() === "B" ? decodeBase64(data) : decodeQuotedPrintable(data.replace(/_/g, " "));
    if (/^utf-?8$/i.test(charset)) return bytesToText(bytes);
    return bytesToText(bytes) || data;
  });
}

/** Splits an address list on commas that are not inside quotes or angle brackets. */
function splitAddressList(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  let inAngle = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '"' && value[i - 1] !== "\\") inQuotes = !inQuotes;
    else if (ch === "<" && !inQuotes) inAngle = true;
    else if (ch === ">" && !inQuotes) inAngle = false;
    if (ch === "," && !inQuotes && !inAngle) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

export function parseAddressList(value: string | undefined): { address: string; name: string | null }[] {
  if (!value) return [];
  const out: { address: string; name: string | null }[] = [];
  const parts = splitAddressList(value);
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const angled = /^(.*)<([^>]+)>/.exec(trimmed);
    if (angled) {
      const name = angled[1].trim().replace(/^"|"$/g, "");
      out.push({ address: angled[2].trim().toLowerCase(), name: decodeHeaderValue(name) || null });
    } else if (trimmed.includes("@")) {
      out.push({ address: trimmed.toLowerCase(), name: null });
    }
  }
  return out;
}

function parsePart(raw: string): Part {
  const { head, body } = splitHeadBody(raw);
  return { headers: parseHeaders(head), body, raw };
}

function attachmentsFrom(part: Part): MimeAttachment | null {
  const { params: ctp } = parseContentType(part.headers["content-type"]);
  const disposition = parseContentType(part.headers["content-disposition"]);
  const isAttachment = disposition.type === "attachment" || disposition.params.filename;
  const hasName = ctp.name || disposition.params.filename;
  if (!isAttachment && !hasName) return null;
  const filename = decodeHeaderValue(disposition.params.filename || ctp.name || "attachment");
  const bytes = decodeTransfer(part.body, part.headers["content-transfer-encoding"], ctp.charset);
  const contentId = (part.headers["content-id"] || "").replace(/^<|>$/g, "") || null;
  return {
    filename: filename.slice(0, 200),
    contentType: ctp.type || "application/octet-stream",
    contentId,
    bytes,
    inline: disposition.type === "inline",
  };
}

/**
 * Walks the MIME tree collecting the first text/plain, first text/html and every
 * attachment. Depth and part count are bounded so a hostile message cannot
 * exhaust the Worker.
 */
function collect(
  part: Part,
  acc: { text: string; html: string | null; attachments: MimeAttachment[] },
  depth = 0,
): void {
  if (depth > 8 || acc.attachments.length > 20) return;
  const { type, params } = parseContentType(part.headers["content-type"]);

  if (type.startsWith("multipart/")) {
    const boundary = params.boundary;
    if (!boundary) return;
    const chunks = part.body.split(`--${boundary}`);
    let count = 0;
    for (const chunk of chunks) {
      if (count++ > MAX_PARTS) break;
      const trimmed = chunk.replace(/^\r?\n/, "");
      if (!trimmed || /^--/.test(trimmed)) continue;
      collect(parsePart(trimmed), acc, depth + 1);
    }
    return;
  }

  const attachment = attachmentsFrom(part);
  if (attachment) {
    acc.attachments.push(attachment);
    return;
  }
  if (type === "text/plain" && !acc.text) {
    acc.text = bytesToText(decodeTransfer(part.body, part.headers["content-transfer-encoding"], params.charset)).trim();
    return;
  }
  if (type === "text/html" && !acc.html) {
    acc.html = bytesToText(decodeTransfer(part.body, part.headers["content-transfer-encoding"], params.charset)).trim();
  }
}

export function parseEmail(raw: string): ParsedEmail {
  const root = parsePart(raw);
  const headers = root.headers;
  const from = parseAddressList(decodeHeaderValue(headers.from))[0] || { address: "", name: null };
  const acc = { text: "", html: null as string | null, attachments: [] as MimeAttachment[] };
  collect(root, acc);

  return {
    headers,
    subject: decodeHeaderValue(headers.subject).slice(0, 500),
    fromAddress: from.address,
    fromName: from.name,
    to: parseAddressList(decodeHeaderValue(headers.to)).map((a) => a.address),
    cc: parseAddressList(decodeHeaderValue(headers.cc)).map((a) => a.address),
    rfcMessageId: (headers["message-id"] || "").trim() || null,
    inReplyTo: (headers["in-reply-to"] || "").trim() || null,
    references: (headers.references || "")
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20),
    text: acc.text,
    html: acc.html,
    attachments: acc.attachments,
  };
}

/** Plain-text rendering of HTML, used for snippets and safe display. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
