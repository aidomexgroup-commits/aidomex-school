import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

/**
 * Roles that may found a school. Every other catalogue role (teachers, bursars,
 * support staff, students, parents) joins an existing school through the
 * invitation flow, so verification alone can never mint an administrator.
 */
const FOUNDING_ROLES = [
  {
    group: "Ownership and board",
    options: [
      { code: "proprietor", label: "Proprietor / School Owner" },
      { code: "co_owner", label: "Co-Owner / Shareholder" },
      { code: "board_chair", label: "Board Chair" },
      { code: "board_member", label: "Board Member" },
      { code: "board_secretary", label: "Board Secretary" },
    ],
  },
  {
    group: "Executive leadership",
    options: [
      { code: "director", label: "Director / CEO" },
      { code: "head_teacher", label: "Head Teacher / Principal" },
      { code: "deputy_head", label: "Deputy Head Teacher" },
    ],
  },
  {
    group: "School administration",
    options: [
      { code: "school_administrator", label: "School Administrator" },
      { code: "registrar", label: "Registrar" },
      { code: "academic_director", label: "Director of Studies" },
      { code: "hr_officer", label: "HR Officer" },
      { code: "system_administrator", label: "System Administrator" },
      { code: "safeguarding_lead", label: "Safeguarding Lead" },
    ],
  },
];

/**
 * Turns an API failure into something the applicant can act on. Delivery
 * problems are never reported as success, and the wording never suggests the
 * school was created when it was not.
 */
function failureMessage(e: any): string {
  if (e?.code === "email_recipient_restricted" || e?.code === "email_misconfigured") {
    return "Email verification is temporarily unavailable. Please contact the platform administrator.";
  }
  if (e?.code === "email_rate_limited") {
    const wait = Number(e?.retryAfter) || 60;
    return `We could not send your verification email right now because email sending is busy. Your registration details have been saved. Please try again in ${wait} seconds.`;
  }
  if (e?.code === "email_recipient_rejected") {
    return "We could not deliver to that email address. Please check the address or use a different one. Your details have not been lost.";
  }
  if (e?.code === "email_unavailable" || e?.code === "email_send_failed") {
    return "We could not send your verification email right now. Your registration details have been saved. Please try again.";
  }
  if (e?.status === 429) {
    const wait = Number(e?.retryAfter);
    return Number.isFinite(wait) && wait > 0
      ? `Please wait ${wait} seconds before requesting another code.`
      : "Please wait before requesting another code.";
  }
  if (e?.status === 400) return "Enter a valid email address.";
  return e?.message || "Something went wrong. Please try again.";
}

export default function RegisterSchool() {
  const { createSchool, requestEmailCode, verifyEmailCode } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({
    schoolName: "",
    adminName: "",
    email: "",
    roleCode: "proprietor",
  });
  const [step, setStep] = useState<"details" | "code">("details");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [agreed, setAgreed] = useState({ terms: false, privacy: false, service_agreement: false, dpa: false });
  const legalDocs = [
    { id: "terms", title: "Terms and Conditions", url: "/legal/terms" },
    { id: "privacy", title: "Privacy Policy", url: "/legal/privacy" },
    { id: "service_agreement", title: "School Service Agreement", url: "/legal/service_agreement" },
    { id: "dpa", title: "Data Processing Agreement", url: "/legal/dpa" },
  ] as const;
  const allAgreed = legalDocs.every((d) => agreed[d.id]);
  const legalAcceptance = {
    accepted: allAgreed,
    documents: legalDocs.filter((d) => agreed[d.id]).map((d) => ({ id: d.id, version: "1.0" })),
  };

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      const res: any = await requestEmailCode(form.email);
      setStep("code");
      setCooldown(Number(res?.resendAfterSeconds) || 60);
      setNotice(`Verification code sent. Please check your inbox and spam folder. We sent a 6-digit code to ${form.email}. It expires in 10 minutes.`);
    } catch (e: any) { setErr(failureMessage(e)); }
    finally { setLoading(false); }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await verifyEmailCode(form.email, code.trim(), undefined, form.adminName);
      await createSchool({
        schoolName: form.schoolName,
        adminName: form.adminName,
        roleCode: form.roleCode,
        legalAcceptance,
      });
      nav("/institution-setup");
    } catch (e: any) { setErr(failureMessage(e)); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-brand">Register Your School</h1>
          <p className="text-sm text-text-muted mt-1">
            {step === "details" ? "Create your school workspace — no password needed" : "Verify your email to continue"}
          </p>
        </div>
        <Card className="p-6">
          {step === "details" ? (
            <form onSubmit={sendCode} className="space-y-4">
              <Input placeholder="School name" value={form.schoolName} onChange={set("schoolName")} required />
              <Input placeholder="Your full name" value={form.adminName} onChange={set("adminName")} required />
              <Input type="email" placeholder="Work email" value={form.email} onChange={set("email")} required />
              <label className="block text-sm text-text-muted">
                Your role at this school
                <select
                  className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-text"
                  value={form.roleCode}
                  onChange={set("roleCode")}
                >
                  {FOUNDING_ROLES.map((group) => (
                    <optgroup key={group.group} label={group.group}>
                      {group.options.map((o) => (
                        <option key={o.code} value={o.code}>{o.label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className="rounded-lg border border-border p-3 space-y-2">
                <p className="text-xs font-semibold text-text">Required legal documents</p>
                {legalDocs.map((d) => (
                  <label key={d.id} className="flex items-start gap-2 text-xs text-text-muted">
                    <input
                      type="checkbox"
                      checked={agreed[d.id]}
                      onChange={(e) => setAgreed({ ...agreed, [d.id]: e.target.checked })}
                      className="mt-0.5"
                    />
                    <span>
                      I have read and accept the{" "}
                      <Link to={d.url} target="_blank" className="text-brand underline">{d.title}</Link>{" "}
                      (version 1.0).
                    </span>
                  </label>
                ))}
              </div>
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading || !allAgreed} className="w-full">
                {loading ? "Sending code…" : allAgreed ? "Send my verification code" : "Accept legal documents to continue"}
              </Button>
            </form>
          ) : (
            <form onSubmit={verify} className="space-y-4">
              {notice && <p className="text-sm text-text-muted">{notice}</p>}
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                required
              />
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading || code.length !== 6} className="w-full">
                {loading ? "Creating…" : "Verify and create school"}
              </Button>
              <div className="flex items-center justify-between text-sm text-text-muted">
                <button type="button" className="hover:underline" onClick={() => { setStep("details"); setCode(""); setErr(""); setNotice(""); setCooldown(0); }}>
                  Change details
                </button>
                <button
                  type="button"
                  disabled={loading || cooldown > 0}
                  className="text-brand font-medium hover:underline disabled:no-underline disabled:opacity-60"
                  onClick={async () => {
                    if (cooldown > 0) return;
                    setErr(""); setLoading(true);
                    try {
                      const res: any = await requestEmailCode(form.email);
                      setCooldown(Number(res?.resendAfterSeconds) || 60);
                      setNotice("Verification code sent. Please check your inbox and spam folder.");
                    }
                    catch (e: any) {
                      setErr(failureMessage(e));
                      const wait = Number((e as any)?.retryAfter);
                      if (Number.isFinite(wait) && wait > 0) setCooldown(wait);
                    }
                    finally { setLoading(false); }
                  }}
                >
                  {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}

          <p className="mt-4 text-xs text-text-muted">
            Joining as a teacher, bursar, support staff member, student or parent? Your school
            administrator sends you an invitation —{" "}
            <Link to="/accept-invitation" className="text-brand font-medium hover:underline">accept it here</Link>.
          </p>
          <div className="mt-4 text-center text-sm text-text-muted">
            Already registered? <Link to="/login" className="text-brand font-medium hover:underline">Sign in</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
