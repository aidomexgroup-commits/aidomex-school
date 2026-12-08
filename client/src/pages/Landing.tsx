import { Link } from "react-router-dom";
import PublicNavbar from "../components/layout/PublicNavbar";
import BrandLogo from "../components/BrandLogo";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";

const pillars = {
  ops: [
    "School administration",
    "Student information",
    "Admissions and enrolment",
    "Staff and human resources",
    "Attendance",
    "Fees and financial management",
    "Communication",
    "Reporting and analytics",
  ],
  teaching: [
    "Curriculum management",
    "Competency-based learning",
    "Lesson planning",
    "Assessments and examinations",
    "Report cards",
    "Digital learning",
    "Student development portfolios",
    "Parent and learner engagement",
  ],
};

const features = [
  { title: "Admissions & Enrolment", desc: "Online applications, review workflows, offers and seamless conversion to learner records." },
  { title: "Student Information", desc: "Profiles, guardians, enrolment history, promotion and alumni tracking." },
  { title: "Academics", desc: "Academic years, classes, subjects, timetables and teacher allocation." },
  { title: "Attendance", desc: "Fast registers for web and mobile, with bulk entry and audit trails." },
  { title: "Finance & Payments", desc: "Fee schedules, invoices, receipts and school-owned payment channels." },
  { title: "Curriculum & Competencies", desc: "Versioned frameworks, outcomes, rubrics and learner portfolios." },
  { title: "Assessment & Reporting", desc: "Formative tasks, examinations, moderation and report cards." },
  { title: "Parent & Learner Portals", desc: "Progress, attendance, invoices, receipts and notices in one place." },
];

const faqs = [
  { q: "Is AIDOMEX only for one type of school?", a: "No. It is designed for nursery, primary, secondary and vocational institutions, with configurable structures." },
  { q: "Can each school keep its own identity?", a: "Yes. Every school has its own subdomain, branding, records, permissions and financial configuration." },
  { q: "Does AIDOMEX pool school funds?", a: "No. School fees and AIDOMEX subscriptions are separate financial domains; schools use their own merchant accounts." },
  { q: "Can the platform support Uganda's curriculum?", a: "Yes. It supports versioned curriculum frameworks sourced from official authorities, including competency-based education." },
  { q: "Is there a mobile experience?", a: "The web app is responsive and mobile-first, with offline-tolerant workflows planned for low-connectivity environments." },
];

export default function Landing() {
  return (
    <div className="bg-white" id="home">
      <PublicNavbar />
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="container-page grid lg:grid-cols-2 gap-10 items-center py-16 md:py-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-soft text-brand px-3 py-1 text-xs font-medium">
              Beyond Grades. Building Skills. Shaping Futures.
            </div>
            <h1 className="mt-5 text-4xl md:text-5xl lg:text-6xl font-bold text-brand leading-tight">
              Beyond Grades. Building Skills. Shaping Futures.
            </h1>
            <p className="mt-5 text-lg text-text-muted max-w-xl">
              AIDOMEX connects school administration, teaching, learning, assessment, finance, parents and learners in one secure, multi-tenant platform.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register"><Button variant="accent" size="lg">Get Started</Button></Link>
              <a href="#platform"><Button variant="secondary" size="lg">Explore the Platform</Button></a>
              <Link to="/login"><Button variant="ghost" size="lg">School Login</Button></Link>
            </div>
            <div className="mt-8 flex items-center gap-6 text-sm text-text-muted">
              <div><span className="font-semibold text-brand">Multi-tenant</span> by design</div>
              <div><span className="font-semibold text-brand">School-owned</span> payments</div>
              <div><span className="font-semibold text-brand">Curriculum-first</span> learning</div>
            </div>
          </div>
          <div className="relative">
            <div className="absolute -inset-4 bg-brand-soft rounded-3xl rotate-2" />
            <img src="/hero.jpg" alt="Modern learning environment" className="relative rounded-3xl shadow-xl w-full object-cover aspect-[16/9]" />
          </div>
        </div>
      </section>

      {/* Platform overview */}
      <section id="platform" className="bg-muted py-20">
        <div className="container-page">
          <div className="max-w-2xl">
            <h2 className="text-3xl md:text-4xl font-bold text-brand">One platform. Two connected pillars.</h2>
            <p className="mt-3 text-text-muted">AIDOMEX brings school operations and teaching and learning into a single coherent workspace.</p>
          </div>
          <div className="mt-10 grid md:grid-cols-2 gap-6">
            <Card className="p-6">
              <h3 className="text-xl font-semibold text-brand">School Operations</h3>
              <ul className="mt-4 grid grid-cols-2 gap-2 text-sm text-text-muted">
                {pillars.ops.map(p => <li key={p} className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-accent" />{p}</li>)}
              </ul>
            </Card>
            <Card className="p-6">
              <h3 className="text-xl font-semibold text-brand">Teaching and Learning</h3>
              <ul className="mt-4 grid grid-cols-2 gap-2 text-sm text-text-muted">
                {pillars.teaching.map(p => <li key={p} className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-accent" />{p}</li>)}
              </ul>
            </Card>
          </div>
        </div>
      </section>

      {/* Solutions */}
      <section id="solutions" className="py-20">
        <div className="container-page">
          <h2 className="text-3xl md:text-4xl font-bold text-brand text-center">Built for every role in the school</h2>
          <p className="mt-3 text-text-muted text-center max-w-2xl mx-auto">From proprietors to learners, each user gets a focused, role-aware workspace.</p>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {["School Owner", "Head Teacher", "Teacher", "Bursar", "Parent", "Learner", "Admissions Officer", "Platform Admin"].map(r => (
              <Card key={r} className="p-5 text-center">
                <div className="w-10 h-10 mx-auto rounded-full bg-brand-soft text-brand flex items-center justify-center font-bold">{r.charAt(0)}</div>
                <h3 className="mt-3 font-semibold text-brand">{r}</h3>
                <p className="mt-1 text-xs text-text-muted">A tailored workspace with the right data and actions.</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="bg-muted py-20">
        <div className="container-page">
          <h2 className="text-3xl md:text-4xl font-bold text-brand">Major modules, elegantly organised</h2>
          <p className="mt-3 text-text-muted max-w-2xl">Clear hierarchy and concise descriptions instead of crowded feature lists.</p>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {features.map(f => (
              <Card key={f.title} className="p-5 hover:shadow-lg transition">
                <h3 className="font-semibold text-brand">{f.title}</h3>
                <p className="mt-2 text-sm text-text-muted">{f.desc}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Curriculum */}
      <section id="curriculum" className="py-20">
        <div className="container-page grid lg:grid-cols-2 gap-10 items-center">
          <div>
            <h2 className="text-3xl md:text-4xl font-bold text-brand">Curriculum and skills at the centre</h2>
            <p className="mt-4 text-text-muted">
              AIDOMEX supports academic achievement alongside competency development: critical thinking, creativity, collaboration, communication and lifelong learning.
            </p>
            <p className="mt-3 text-text-muted">
              It is built for Uganda's curriculum and competency-based education, while allowing configurable education frameworks for other jurisdictions through versioned, sourced curriculum catalogues.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-text-muted">
              {["Versioned curriculum frameworks with source provenance", "Competency evidence and learner portfolios", "Rubrics, moderation and report cards", "School-selected frameworks and grading policies"].map(x => (
                <li key={x} className="flex items-center gap-2"><span className="text-success">✓</span>{x}</li>
              ))}
            </ul>
          </div>
          <Card className="p-6 bg-brand text-white">
            <h3 className="text-xl font-semibold">Knowledge, Skills, Values and Attitudes</h3>
            <p className="mt-3 text-indigo-100 text-sm">
              Capture evidence across knowledge, skills, values and attitudes with teacher observation, projects, presentations and practical demonstrations.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
              {["Communication", "Collaboration", "Critical thinking", "Problem solving", "Creativity", "Digital literacy"].map(s => (
                <div key={s} className="bg-white/10 rounded-lg px-3 py-2">{s}</div>
              ))}
            </div>
          </Card>
        </div>
      </section>

      {/* Multi-school SaaS */}
      <section className="bg-muted py-20">
        <div className="container-page">
          <h2 className="text-3xl md:text-4xl font-bold text-brand text-center">Multi-school SaaS, strict isolation</h2>
          <p className="mt-3 text-text-muted text-center max-w-2xl mx-auto">
            Independent schools register and operate on the same platform while maintaining separate identities, records, finances, permissions and configurations.
          </p>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {["School identities and branding", "Student and staff records", "Financial accounts", "User permissions", "Academic structures", "Reports and configurations"].map(x => (
              <Card key={x} className="p-5"><p className="font-medium text-brand">{x}</p></Card>
            ))}
          </div>
          <div className="mt-8 text-center">
            <Link to="/register"><Button variant="accent" size="lg">Register Your School</Button></Link>
          </div>
        </div>
      </section>

      {/* Parent & student */}
      <section className="py-20">
        <div className="container-page grid md:grid-cols-2 gap-6">
          <Card className="p-6">
            <h3 className="text-xl font-semibold text-brand">Parent and student engagement</h3>
            <p className="mt-3 text-text-muted text-sm">Clear entry points for parents and learners with role-appropriate access to progress, attendance, invoices and notices.</p>
          </Card>
          <Card className="p-6">
            <h3 className="text-xl font-semibold text-brand">Online learning and digital classrooms</h3>
            <p className="mt-3 text-text-muted text-sm">Resources, assignments, online lesson links and completion tracking connected to curriculum outcomes.</p>
          </Card>
        </div>
      </section>

      {/* Finance */}
      <section className="bg-muted py-20">
        <div className="container-page grid md:grid-cols-2 gap-6 items-center">
          <div>
            <h2 className="text-3xl md:text-4xl font-bold text-brand">School finance and payments</h2>
            <p className="mt-4 text-text-muted">Fee schedules, invoices, receipts, balances and reconciliation. Payments use school-owned merchant configurations across supported channels.</p>
            <p className="mt-3 text-sm text-text-muted">Browser return pages are informational only; authoritative status comes from verified server-to-server confirmation.</p>
          </div>
          <Card className="p-6">
            <div className="grid grid-cols-2 gap-3 text-sm">
              {["MTN Mobile Money", "Airtel Money", "Card payments", "Bank transfer", "Receipts", "Reconciliation"].map(x => (
                <div key={x} className="bg-brand-soft rounded-lg px-3 py-2 text-brand font-medium">{x}</div>
              ))}
            </div>
          </Card>
        </div>
      </section>

      {/* Security */}
      <section className="py-20">
        <div className="container-page">
          <h2 className="text-3xl md:text-4xl font-bold text-brand text-center">Security and data protection</h2>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {["Tenant isolation by default", "Role-based access control", "Audit trails", "Encrypted secrets", "MFA for privileged roles", "Private file access", "Backups and recovery", "Privacy by design"].map(x => (
              <Card key={x} className="p-4 text-center"><p className="text-sm font-medium text-brand">{x}</p></Card>
            ))}
          </div>
        </div>
      </section>

      {/* Mobile */}
      <section className="bg-muted py-20">
        <div className="container-page text-center">
          <h2 className="text-3xl md:text-4xl font-bold text-brand">Mobile accessibility</h2>
          <p className="mt-4 text-text-muted max-w-2xl mx-auto">Responsive layouts from small phones upward, with offline-tolerant attendance and classroom workflows planned for low-connectivity environments.</p>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-20">
        <div className="container-page">
          <h2 className="text-3xl md:text-4xl font-bold text-brand text-center">Subscription plans</h2>
          <p className="mt-3 text-text-muted text-center max-w-2xl mx-auto">Entitlement-based plans that scale with your school. Contact us for current pricing and onboarding.</p>
          <div className="mt-10 grid md:grid-cols-3 gap-6">
            {[
              { name: "Starter", desc: "For small schools beginning their digital journey.", items: ["Core SIS", "Attendance", "Fee invoicing", "Basic reports"] },
              { name: "Growth", desc: "For schools expanding teaching and finance capabilities.", items: ["Everything in Starter", "Curriculum mapping", "Assessments", "Parent portal"] },
              { name: "Enterprise", desc: "For multi-campus and advanced operational needs.", items: ["Everything in Growth", "Advanced analytics", "Integrations", "Priority support"] },
            ].map(p => (
              <Card key={p.name} className="p-6 flex flex-col">
                <h3 className="text-xl font-semibold text-brand">{p.name}</h3>
                <p className="mt-2 text-sm text-text-muted">{p.desc}</p>
                <ul className="mt-4 space-y-2 text-sm text-text-muted flex-1">
                  {p.items.map(i => <li key={i} className="flex items-center gap-2"><span className="text-success">✓</span>{i}</li>)}
                </ul>
                <Link to="/register" className="mt-6"><Button variant="secondary" className="w-full">Get Started</Button></Link>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-muted py-20">
        <div className="container-page max-w-3xl">
          <h2 className="text-3xl md:text-4xl font-bold text-brand text-center">Frequently asked questions</h2>
          <div className="mt-8 space-y-3">
            {faqs.map(f => (
              <Card key={f.q} className="p-5">
                <h3 className="font-semibold text-brand">{f.q}</h3>
                <p className="mt-2 text-sm text-text-muted">{f.a}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-20">
        <div className="container-page">
          <Card className="p-10 md:p-14 text-center bg-brand text-white">
            <h2 className="text-3xl md:text-4xl font-bold">Ready to transform your school?</h2>
            <p className="mt-3 text-indigo-100 max-w-xl mx-auto">Register your school today and start building a connected learning community.</p>
            <div className="mt-6 flex justify-center gap-3 flex-wrap">
              <Link to="/register"><Button variant="accent" size="lg">Get Started</Button></Link>
              <Link to="/login"><Button variant="secondary" size="lg" className="bg-white/10 text-white border-white/20 hover:bg-white/20">School Login</Button></Link>
            </div>
          </Card>
        </div>
      </section>

      {/* Footer */}
      <footer id="about" className="bg-brand-dark text-indigo-100">
        <div className="container-page py-12 grid md:grid-cols-4 gap-8 text-sm">
          <div>
            <BrandLogo size="sm" tone="light" />
            <p className="mt-3 text-indigo-200">The Complete School Operating System.</p>
            <p className="mt-1 text-indigo-200">Beyond Grades. Building Skills. Shaping Futures.</p>
          </div>
          <div>
            <h4 className="font-semibold text-white">Product</h4>
            <ul className="mt-3 space-y-2">
              <li><a href="#platform" className="hover:text-white">Platform</a></li>
              <li><a href="#features" className="hover:text-white">Features</a></li>
              <li><a href="#curriculum" className="hover:text-white">Curriculum</a></li>
              <li><a href="#pricing" className="hover:text-white">Pricing</a></li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white">Company</h4>
            <ul className="mt-3 space-y-2">
              <li><a href="#about" className="hover:text-white">About</a></li>
              <li><a href="#" className="hover:text-white">Security</a></li>
              <li><a href="#" className="hover:text-white">Privacy</a></li>
              <li><a href="#" className="hover:text-white">Terms</a></li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-white">Support</h4>
            <ul className="mt-3 space-y-2">
              <li><a href="#" className="hover:text-white">Contact</a></li>
              <li><a href="#" className="hover:text-white">Status</a></li>
              <li><a href="#" className="hover:text-white">Documentation</a></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="container-page py-4 text-xs text-indigo-200 flex justify-between">
            <span>© {new Date().getFullYear()} AIDOMEX. All rights reserved.</span>
            <span>Uganda-first. Globally ready.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
