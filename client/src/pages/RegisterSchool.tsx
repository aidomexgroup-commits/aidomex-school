import { useState } from "react";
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
  if (e?.status === 429) {
    const wait = Number(e?.retryAfter);
    return Number.isFinite(wait) && wait > 0
      ? `Your request has been received. Please wait ${wait} seconds before requesting another code.`
      : "Your request has been received. Please wait before requesting another code.";
  }
  if (e?.status === 400) return "Enter a valid email address.";
  if (e?.code === "email_recipient_restricted") {
    return "Email delivery is temporarily unavailable for this address, so no code was sent. Your details have not been lost — please try again shortly.";
  }
  if (e?.code === "email_unavailable" || e?.status === 503) {
    return "Email delivery is temporarily unavailable. Your school has not been created and your details have not been lost — please try again shortly.";
  }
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

  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await requestEmailCode(form.email);
      setStep("code");
      setNotice(`We sent a 6-digit code to ${form.email}. It expires in 10 minutes.`);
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
      });
      nav("/dashboard");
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
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading} className="w-full">
                {loading ? "Sending code…" : "Send my verification code"}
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
                <button type="button" className="hover:underline" onClick={() => { setStep("details"); setCode(""); setErr(""); setNotice(""); }}>
                  Change details
                </button>
                <button
                  type="button"
                  className="text-brand font-medium hover:underline"
                  onClick={async () => {
                    setErr(""); setLoading(true);
                    try { await requestEmailCode(form.email); setNotice("A new code is on its way."); }
                    catch (e: any) { setErr(failureMessage(e)); }
                    finally { setLoading(false); }
                  }}
                >
                  Resend code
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
