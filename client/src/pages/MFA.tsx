import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CodeForm, RecoveryCodes, TwoStepSetup } from "../components/TwoStep";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { api } from "../lib/api";
import { Loaded, PageTitle, showDay, useLoad } from "../lib/load";
import { friendlyError } from "../lib/nextPath";

type Doing = "replace" | "codes" | "off";
const TITLE: Record<Doing, string> = { replace: "Change the phone or app", codes: "Make new recovery codes", off: "Turn off two-step sign-in" };

export default function MFA() {
  const nav = useNavigate();
  const from = useLoad("/mfa/status");
  const [doing, setDoing] = useState<Doing | null>(null);
  const [key, setKey] = useState<{ secret: string; otpauth: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [opened] = useState(() => new Date().toISOString());
  const s = from.data;
  const finish = (text: string) => { setDoing(null); setKey(null); setCodes(null); setNotice(text); from.reload(); };
  const send = async (given: object) => {
    setBusy(true); setError("");
    const post = (path: string) => api(path, { method: "POST", body: JSON.stringify(given) });
    try {
      if (doing === "replace") setKey(await post("/mfa/enroll"));
      else if (doing === "codes") setCodes((await post("/mfa/recovery-codes")).recoveryCodes);
      else { await post("/mfa/disable"); finish("Two-step sign-in is off."); }
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const open = (d: Doing) => { setDoing(d); setError(""); setNotice(""); };
  return (
    <div className="max-w-lg space-y-5">
      <PageTitle title="Two-step sign-in">After your password or email code, a code from your phone. Somebody who learns your password still cannot get in.</PageTitle>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      <Loaded from={from}>
        <Card className="space-y-4 p-5 text-sm">
          {codes ? <RecoveryCodes codes={codes} onDone={() => finish("Your new recovery codes work now. The old ones do not.")} />
            : key ? <TwoStepSetup start={key} onDone={() => finish("Your new app is in use.")} />
            : !s?.enabled ? (
              <>
                {s?.required && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">Your role needs two-step sign-in{s.setupBy && s.setupBy > opened ? `. Set it up by ${showDay(s.setupBy)}` : ""}.</p>}
                <TwoStepSetup onDone={() => { window.location.assign("/home"); }} />
              </>
            ) : doing ? (
              <>
                <h2 className="font-semibold text-text">{TITLE[doing]}</h2>
                <CodeForm label="Continue" busy={busy} error={error} onSend={(g) => void send(g)} />
                <Button size="sm" variant="secondary" onClick={() => setDoing(null)}>Cancel</Button>
              </>
            ) : (
              <>
                <p className="text-text">Status: <Badge tone="success">On</Badge></p>
                <p className={s.recoveryCodesLeft < 3 ? "font-medium text-amber-800" : "text-text"}>Recovery codes left: {s.recoveryCodesLeft}.{s.recoveryCodesLeft < 3 ? " Make new ones, so that a lost phone does not lock you out." : ""}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => open("codes")}>{TITLE.codes}</Button>
                  <Button size="sm" variant="secondary" onClick={() => open("replace")}>{TITLE.replace}</Button>
                  {!s.required && <Button size="sm" variant="secondary" onClick={() => open("off")}>Turn off</Button>}
                </div>
              </>
            )}
        </Card>
      </Loaded>
      <button className="text-sm font-medium text-brand hover:underline" onClick={() => nav("/support")}>Need help?</button>
    </div>
  );
}
