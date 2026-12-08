import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

export default function MFA() {
  const [status, setStatus] = useState<any>(null);
  const [secret, setSecret] = useState("");
  const [otpauth, setOtpauth] = useState("");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");

  const load = async () => { try { setStatus(await api("/mfa/status")); } catch (e:any){ setMsg(e.message);} };
  useEffect(() => { load(); }, []);

  const enroll = async () => {
    const d = await api("/mfa/enroll", { method: "POST" });
    setSecret(d.secret); setOtpauth(d.otpauth);
  };
  const verify = async () => {
    await api("/mfa/verify", { method: "POST", body: JSON.stringify({ code }) });
    setMsg("MFA enabled"); setSecret(""); setOtpauth(""); load();
  };

  return (
    <div className="space-y-6 max-w-lg">
      <h1 className="text-2xl font-bold text-text">Multi-Factor Authentication</h1>
      {msg && <div className="text-sm text-brand">{msg}</div>}
      <Card>
        <p className="text-sm text-text-muted mb-2">Status: {status?.enabled ? "Enabled" : "Not enabled"}</p>
        {!secret && <Button onClick={enroll}>Enroll MFA</Button>}
        {secret && (
          <div className="space-y-3 mt-3">
            <p className="text-xs text-text-muted break-all">Secret: {secret}</p>
            <p className="text-xs text-text-muted break-all">OTPAuth: {otpauth}</p>
            <Input value={code} onChange={e=>setCode(e.target.value)} placeholder="6-digit code" />
            <Button onClick={verify}>Verify & Enable</Button>
          </div>
        )}
      </Card>
    </div>
  );
}