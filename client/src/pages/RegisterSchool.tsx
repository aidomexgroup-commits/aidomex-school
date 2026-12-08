import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

export default function RegisterSchool() {
  const { registerSchool } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ schoolName: "", adminName: "", email: "", password: "" });
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await registerSchool(form);
      nav("/dashboard");
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-brand">Register Your School</h1>
          <p className="text-sm text-text-muted mt-1">Create your school workspace in minutes</p>
        </div>
        <Card className="p-6">
          <form onSubmit={submit} className="space-y-4">
            <Input placeholder="School name" value={form.schoolName} onChange={set("schoolName")} required />
            <Input placeholder="Administrator name" value={form.adminName} onChange={set("adminName")} required />
            <Input type="email" placeholder="Email" value={form.email} onChange={set("email")} required />
            <Input type="password" placeholder="Password (min 8)" value={form.password} onChange={set("password")} required />
            {err && <p className="text-red-600 text-sm">{err}</p>}
            <Button disabled={loading} className="w-full">{loading ? "Creating…" : "Create School"}</Button>
          </form>
          <div className="mt-4 text-center text-sm text-text-muted">
            Already registered? <Link to="/login" className="text-brand font-medium hover:underline">Sign in</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
