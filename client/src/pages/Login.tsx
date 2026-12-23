import { useNavigate, useParams, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import SignInForm from "../components/SignInForm";
import SchoolFrame, { usePublicSchool } from "../components/SchoolFrame";
import Button from "../components/ui/Button";
import { safeNext } from "../lib/nextPath";

/** Used for /login and /schools/:slug/login. */
export default function Login() {
  const { slug } = useParams<{ slug: string }>();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { user, loading, logout, setTenant } = useAuth();
  const school = usePublicSchool(slug);

  // /home opens the right dashboard, or explains why there is none.
  const target = safeNext(params.get("next")) || (slug ? `/home?school=${encodeURIComponent(slug)}` : "/home");
  const proceed = () => nav(target, { replace: true });

  return (
    <SchoolFrame slug={slug} school={school} title={school ? `Sign in to ${school.name}` : "Sign in"} intro="For parents, teachers, students and staff.">
      {loading ? (
        <p className="text-sm text-text-muted">Loading…</p>
      ) : user ? (
        <div className="space-y-3">
          <p className="text-sm text-text">You are signed in as <strong className="break-all">{user.email}</strong>.</p>
          <Button className="w-full" onClick={() => { if (slug) setTenant(slug); proceed(); }}>Continue</Button>
          <Button variant="secondary" className="w-full" onClick={() => void logout()}>Use another account</Button>
        </div>
      ) : (
        <SignInForm slug={slug} startWithCode={params.get("method") === "code"} onSignedIn={proceed} />
      )}
      {!user && (
        <p className="mt-4 text-center text-sm text-text-muted">
          {slug ? (
            <>Parent without access? <Link to={`/schools/${slug}/request-access`} className="font-medium text-brand hover:underline">Request parent access</Link></>
          ) : (
            <>New here? <Link to="/register/parent" className="font-medium text-brand hover:underline">Parent account</Link> or <Link to="/register" className="font-medium text-brand hover:underline">register a school</Link></>
          )}
        </p>
      )}
    </SchoolFrame>
  );
}
