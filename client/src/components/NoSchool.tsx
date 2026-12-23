import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { REQUEST_STATUS } from "../pages/RequestParentAccess";
import type { MySchool } from "./layout/AppShell";
import Button from "./ui/Button";
import Card from "./ui/Card";

/** Shown instead of a dashboard when the person has no active membership here. */
export default function NoSchool({ slug, reason, schools, onOpen }: { slug: string | null; reason: string | null; schools: MySchool[]; onOpen: (slug: string) => void }) {
  const [requests, setRequests] = useState<any[]>([]);
  useEffect(() => { api("/access/parent-requests").then((d) => setRequests(d.requests || [])).catch(() => { /* optional */ }); }, []);
  return (
    <Card className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-bold text-brand">
        {reason === "school_unavailable" ? "This school is not available" : slug ? "You do not have access to this school" : "Your account is not connected to a school yet"}
      </h1>
      <p className="mt-2 text-sm text-text-muted">
        {reason === "school_unavailable" ? "Please contact the school." : "You are signed in, but a school must give you access before you can see anything."}
      </p>
      {schools.length > 0 && (
        <div className="mt-5 space-y-2">
          <h2 className="text-sm font-semibold text-text">Your schools</h2>
          {schools.map((s) => <Button key={s.slug} variant="secondary" className="w-full" onClick={() => onOpen(s.slug)}>Open {s.name}</Button>)}
        </div>
      )}
      {requests.length > 0 && (
        <div className="mt-5">
          <h2 className="text-sm font-semibold text-text">Your parent access requests</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {requests.map((r) => <li key={r.id}>{r.schoolName}, {r.childName}: <span className="text-text-muted">{REQUEST_STATUS[r.status] || r.status}</span></li>)}
          </ul>
        </div>
      )}
      <ul className="mt-5 list-disc space-y-2 pl-5 text-sm text-text">
        <li>
          <strong>Parents:</strong>{" "}
          {slug && reason !== "school_unavailable"
            ? <Link to={`/schools/${encodeURIComponent(slug)}/request-access`} className="font-medium text-brand hover:underline">request parent access</Link>
            : <><Link to="/schools" className="font-medium text-brand hover:underline">find your school</Link> and choose “Request parent access”. If it is not in the list, ask the school for its BigSchools link</>}.
        </li>
        <li><strong>Teachers and staff:</strong> ask the school to send an invitation to your email address.</li>
      </ul>
    </Card>
  );
}
