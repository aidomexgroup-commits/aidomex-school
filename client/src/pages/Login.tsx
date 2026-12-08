import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenant, setTenant] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await login(email, password, tenant || undefined);
      nav("/dashboard");
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-brand">School Login</h1>
          <p className="text-sm text-text-muted mt-1">Access your school workspace</p>
        </div>
        <Card className="p-6">
          <form onSubmit={submit} className="space-y-4">
            <Input type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)} required />
            <Input type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required />
            <Input placeholder="School slug (optional)" value={tenant} onChange={e=>setTenant(e.target.value)} />
            {err && <p className="text-red-600 text-sm">{err}</p>}
            <Button disabled={loading} className="w-full">{loading ? "Signing in…" : "Sign In"}</Button>
          </form>
          <div className="mt-4 text-center text-sm text-text-muted">
            New school? <Link to="/register" className="text-brand font-medium hover:underline">Register here</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
