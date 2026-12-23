import { useState } from "react";
import type { FormEvent } from "react";
import { friendlyError } from "../lib/nextPath";
import { FILE_TYPES, saveToDevice, when, type Message } from "../lib/support";
import Button from "./ui/Button";

/** The messages of a ticket. `filePath` is missing where files cannot be opened. */
export function Messages({ messages, filePath, you = "You" }: { messages: Message[]; filePath?: string; you?: string }) {
  const [err, setErr] = useState("");
  return (
    <>
      <ol className="space-y-3">
        {messages.map((m) => (
          <li key={m.id} className={`rounded-lg border p-3 text-sm ${m.private ? "border-amber-300 bg-amber-50" : m.fromStaff ? "border-brand/20 bg-brand-soft" : "border-border bg-white"}`}>
            <p className="text-xs text-text-muted"><strong className="text-text">{m.fromStaff ? m.author || "BigSchools support" : m.author || you}</strong>, {when(m.createdAt)}{m.private ? ". Private note, only for staff" : ""}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-text">{m.body}</p>
            {m.files.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {m.files.map((f) => (
                  <li key={f.id} className="break-all">
                    {filePath
                      ? <button type="button" className="text-left font-medium text-brand underline" onClick={() => { setErr(""); saveToDevice(`${filePath}/${f.id}`, f.name).catch(() => setErr("The file could not be opened.")); }}>{f.name}</button>
                      : f.name} <span className="text-text-muted">({Math.max(1, Math.round(f.size / 1024))} KB)</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
    </>
  );
}

export function FilePicker({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  return (
    <label className="block text-sm font-medium text-text">
      Attach files (optional)
      <input type="file" multiple accept={FILE_TYPES} className="mt-1 block w-full text-sm font-normal" onChange={(e) => onChange([...(e.target.files || [])].slice(0, 5))} />
      <span className="mt-1 block text-xs font-normal text-text-muted">Up to 5 pictures or PDF files, 5 MB each.{files.length ? ` ${files.length} chosen.` : ""}</span>
    </label>
  );
}

export function ReplyForm({ withFiles, onSend }: { withFiles: boolean; onSend: (message: string, files: File[]) => Promise<string | void> }) {
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [round, setRound] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { const warning = await onSend(message, files); setMessage(""); setFiles([]); setRound((n) => n + 1); if (warning) setErr(warning); }
    catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <label className="block text-sm font-medium text-text">Your message
        <textarea className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm" rows={4} minLength={2} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} required />
      </label>
      {withFiles && <FilePicker key={round} files={files} onChange={setFiles} />}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <Button disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
    </form>
  );
}

export function SafetyNotice() {
  return (
    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      <p className="font-semibold">Is a child in danger now?</p>
      <p>Call the police first. In Uganda: 999 or 112. The child helpline is 116. We cannot send help.</p>
      <p className="mt-1">Only a few named people at BigSchools can read this report. Your school cannot see it.</p>
    </div>
  );
}
