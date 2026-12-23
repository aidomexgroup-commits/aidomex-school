import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Button from "./ui/Button";
import Input from "./ui/Input";

/** Asks for the written reason that every decision about access needs. */
export default function ReasonForm({ label, busy, onSend, onCancel, children }: { label: string; busy: boolean; onSend: (reason: string) => void; onCancel: () => void; children?: ReactNode }) {
  const [reason, setReason] = useState("");
  return (
    <form className="mt-3 rounded-lg bg-muted p-3 text-sm" onSubmit={(e: FormEvent) => { e.preventDefault(); onSend(reason); }}>
      {children}
      <label className="block font-medium text-text">{label}<Input className="mt-1" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} required autoFocus /></label>
      <div className="mt-3 flex gap-2"><Button size="sm" disabled={busy}>Confirm</Button><Button size="sm" type="button" variant="secondary" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}
