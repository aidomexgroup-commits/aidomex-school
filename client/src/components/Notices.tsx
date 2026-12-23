import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { noticeTitle } from "../lib/notices";

/** Warnings, limits and suspensions that concern this person or a school they manage. */
export default function Notices({ page }: { page: string }) {
  const [notices, setNotices] = useState<any[]>([]);
  useEffect(() => { api("/account/notices").then((d) => setNotices(d.notices || [])).catch(() => { /* shown on the next page */ }); }, [page]);
  const close = (id: string) => { setNotices((all) => all.filter((n) => n.id !== id)); void api(`/account/notices/${id}/seen`, { method: "POST" }).catch(() => { /* comes back */ }); };
  return (
    <>
      {notices.map((n) => (
        <div key={n.id} role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p><strong>{noticeTitle(n.kind, n.about, n.schoolName)}.</strong> <Link to={n.path} className="font-medium underline">Read the reason or appeal</Link></p>
          {["warn", "listing_hidden"].includes(n.kind) && <button className="font-medium underline" onClick={() => close(n.id)}>Close</button>}
        </div>
      ))}
    </>
  );
}
