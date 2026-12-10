const columns: { title: string; links: [string, string][] }[] = [
  { title: "Product", links: [["Platform", "#platform"], ["Features", "#features"], ["Curriculum", "#curriculum"], ["Pricing", "#pricing"]] },
  { title: "Solutions", links: [["Home", "#home"], ["Introduction", "#introduction"], ["Roles", "#solutions"], ["Security", "#security"]] },
  { title: "Support", links: [["Contact", "mailto:support@bigschools.space"], ["Status", "#"], ["Documentation", "#"]] },
];

export default function SiteFooter() {
  return (
    <footer id="about" className="bg-forest text-white">
      <div className="mx-auto max-w-7xl px-5 py-14 md:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div>
            <div className="text-lg font-bold">BIG SCHOOLS</div>
            <p className="mt-2 text-sm text-white/70">The Complete School Operating System.</p>
            <p className="mt-1 text-sm text-white/70">Beyond Grades. Building Skills. Shaping Futures.</p>
          </div>
          {columns.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <h4 className="text-sm font-semibold text-white">{c.title}</h4>
              <ul className="mt-4 space-y-2.5 text-sm text-white/70">
                {c.links.map(([label, href]) => (
                  <li key={label}>
                    <a href={href} className="transition hover:text-white">{label}</a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <div>
            <h4 className="text-sm font-semibold text-white">Legal</h4>
            <ul className="mt-4 space-y-2.5 text-sm text-white/70">
              <li><a href="#about" className="transition hover:text-white">Privacy Policy</a></li>
              <li><a href="#about" className="transition hover:text-white">Terms of Service</a></li>
              <li><a href="#about" className="transition hover:text-white">Contact</a></li>
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-2 border-t border-white/15 pt-6 text-xs text-white/55 md:flex-row md:justify-between">
          <span>© 2026 BIG SCHOOLS. All rights reserved.</span>
          <span>Uganda-first. Globally ready.</span>
        </div>
      </div>
    </footer>
  );
}
