import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Card from "../components/ui/Card";
import { Loaded, PageTitle, showDay, useLoad } from "../lib/load";

const ROLE: Record<string, string> = { owner: "Owner", admin: "Administrator", teacher: "Teacher", bursar: "Bursar", staff: "Staff", parent: "Parent", student: "Student" };

export default function Profile() {
  const from = useLoad("/portal/profile");
  const p = from.data;
  return (
    <div className="space-y-5">
      <PageTitle title="My Profile">What this school sees about your account.</PageTitle>
      <Loaded from={from}>
        {p && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5 text-sm">
              <h2 className="font-semibold text-text">Account</h2>
              <dl className="mt-3 space-y-3">
                <Row name="Name">{p.person.name}</Row><Row name="Email">{p.person.email}</Row><Row name="School">{p.school}</Row><Row name="Role">{ROLE[p.role] || p.role}</Row><Row name="Member since">{showDay(p.since)}</Row>
                <Row name="Two-step sign-in">{p.person.twoStep ? "On" : <Link to="/mfa" className="font-medium text-brand hover:underline">Off, set it up</Link>}</Row>
              </dl>
              <p className="mt-4 text-text-muted">To change your name or email address, write to <Link to="/support" className="font-medium text-brand hover:underline">support</Link>. To set a new password, use <Link to="/forgot-password" className="font-medium text-brand hover:underline">password reset</Link>.</p>
            </Card>
            {p.role === "teacher" && <Card className="p-5 text-sm"><h2 className="font-semibold text-text">Classes</h2>{p.classes.length ? <ul className="mt-2 divide-y divide-border">{p.classes.map((k: any) => <li key={k.id} className="flex justify-between gap-3 py-2"><span className="font-medium text-text">{k.name}</span><span className="text-text-muted">{k.subjects || "No subject"}</span></li>)}</ul> : <p className="mt-2 text-text-muted">No class is assigned to you yet.</p>}</Card>}
            {(p.children.length > 0 || p.role === "parent") && <Card className="p-5 text-sm"><h2 className="font-semibold text-text">Children</h2>{p.children.length ? <ul className="mt-2 divide-y divide-border">{p.children.map((k: any) => <li key={k.id} className="flex justify-between gap-3 py-2"><span className="font-medium text-text">{k.firstName} {k.lastName}</span><span className="capitalize text-text-muted">{k.relationship || "Guardian"}</span></li>)}</ul> : <p className="mt-2 text-text-muted">No child is connected to your account.</p>}</Card>}
          </div>
        )}
      </Loaded>
    </div>
  );
}
function Row({ name, children }: { name: string; children: ReactNode }) {
  return <div><dt className="text-text-muted">{name}</dt><dd className="break-words font-medium text-text">{children}</dd></div>;
}
