// Text is cleaned again before it is shown: a second guard, and the only one for
// text that is still being edited in the live preview.
export { sanitizeRichText as safeHtml, textOfRich } from "../../../shared/rich-text.js";

export function lines(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
  return String(value || "").split("\n").map((s) => s.trim()).filter(Boolean);
}
