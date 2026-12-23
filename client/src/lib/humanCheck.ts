/**
 * The bot check. It appears only when the server asks for it (see
 * src/lib/bot-check.ts), so most people never load or see it.
 */
declare global { interface Window { turnstile?: { render: (el: HTMLElement, o: object) => string; remove: (id: string) => void } } }

let script: Promise<void> | null = null;
function load(): Promise<void> {
  script ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => { script = null; el.remove(); reject(new Error("The security check could not be loaded. Check your connection and try again.")); };
    document.head.appendChild(el);
  });
  return script;
}

async function ask(siteKey: string): Promise<string> {
  await load();
  return new Promise<string>((resolve, reject) => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Security check");
    dialog.style.cssText = "margin:auto;border:0;border-radius:12px;padding:24px;max-width:360px;font:inherit";
    const text = document.createElement("p");
    text.textContent = "Quick security check";
    text.style.cssText = "margin:0 0 12px;font-weight:600";
    const box = document.createElement("div");
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.textContent = "Cancel";
    cancel.style.cssText = "margin-top:12px;text-decoration:underline";
    dialog.append(text, box, cancel);
    document.body.appendChild(dialog);
    let widget = "";
    const close = () => { if (widget) window.turnstile?.remove(widget); dialog.remove(); };
    const stop = () => { close(); reject(new Error("The security check was not finished. Please try again.")); };
    cancel.onclick = stop;
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); stop(); });
    dialog.showModal();
    widget = window.turnstile!.render(box, {
      sitekey: siteKey,
      callback: (token: string) => { close(); resolve(token); },
      "error-callback": () => { text.textContent = "The check did not work. Press Cancel and try again."; return true; },
    });
  });
}

/** Sends a request, and once more with an answer when the server asks for the check. */
export async function withHumanCheck<T>(send: (humanToken?: string) => Promise<T>): Promise<T> {
  try { return await send(); }
  catch (e: any) {
    if (e?.code !== "human_check_required" || !e.data?.siteKey) throw e;
    return send(await ask(e.data.siteKey));
  }
}
