import { Link } from "react-router-dom";

export type LegalDoc = { id: string; title: string; version: string; url: string };
export const USER_DOCS: LegalDoc[] = [
  { id: "terms", title: "Terms and Conditions", version: "1.0", url: "/legal/terms" },
  { id: "privacy", title: "Privacy Policy", version: "1.0", url: "/legal/privacy" },
];
export const SCHOOL_DOCS: LegalDoc[] = [
  ...USER_DOCS,
  { id: "service_agreement", title: "School Service Agreement", version: "1.0", url: "/legal/service_agreement" },
  { id: "dpa", title: "Data Processing Agreement", version: "1.0", url: "/legal/dpa" },
];

export const allAccepted = (docs: LegalDoc[], agreed: Record<string, boolean>) => docs.every((d) => agreed[d.id]);
export const acceptance = (docs: LegalDoc[], agreed: Record<string, boolean>) => ({
  accepted: allAccepted(docs, agreed),
  documents: docs.filter((d) => agreed[d.id]).map(({ id, version }) => ({ id, version })),
});

/** One unticked box for each document. Nothing is accepted for the person. */
export default function LegalChecks({ docs, agreed, onChange }: { docs: LegalDoc[]; agreed: Record<string, boolean>; onChange: (next: Record<string, boolean>) => void }) {
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-xs font-semibold text-text">Required legal documents</legend>
      {docs.map((d) => (
        <label key={d.id} className="flex items-start gap-2 text-xs text-text-muted">
          <input type="checkbox" className="mt-0.5" checked={!!agreed[d.id]} onChange={(e) => onChange({ ...agreed, [d.id]: e.target.checked })} />
          <span>I have read and accept the <Link to={d.url} target="_blank" className="text-brand underline">{d.title}</Link> (version {d.version}).</span>
        </label>
      ))}
    </fieldset>
  );
}

/** People do not see or reach this field; simple bots fill it in. */
export function HiddenField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1, overflow: "hidden" }}>
      <label>Leave this empty<input tabIndex={-1} autoComplete="off" name="website" value={value} onChange={(e) => onChange(e.target.value)} /></label>
    </div>
  );
}
