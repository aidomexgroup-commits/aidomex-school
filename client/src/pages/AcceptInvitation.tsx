import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, setToken, setTenantSlug } from "../lib/api";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

export default function AcceptInvitation() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const token = params.get("token") || "";
  const [form, setForm] = useState({ fullName: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const d = await api("/auth/accept-invitation", {
        method: "POST",
        body: JSON.stringify({ token, password: form.password, fullName: form.fullName || undefined }),
      });
      setToken(d.token);
      setTenantSlug(d.tenant.slug);
      nav("/workforce");
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold text-brand text-center mb-1">Accept your invitation</h1>
        <p className="text-sm text-text-muted text-center mb-5">Join your school workspace on BIG SCHOOLS.</p>
        <Card className="p-6">
          {!token ? (
            <p className="text-sm text-red-600">This link is missing its invitation token.</p>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <Input placeholder="Your full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
              <Input type="password" placeholder="Choose a password (min 8)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button className="w-full" disabled={loading}>{loading ? "Joining…" : "Join school"}</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
