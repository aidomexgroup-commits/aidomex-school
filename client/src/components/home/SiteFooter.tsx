const legalLinks: [string, string][] = [
  ["Terms and Conditions", "/legal/terms"],
  ["Privacy Policy", "/legal/privacy"],
  ["School Service Agreement", "/legal/service_agreement"],
  ["Data Processing Agreement", "/legal/dpa"],
  ["Acceptable Use Policy", "/legal/acceptable_use"],
  ["Child Data Protection Notice", "/legal/child_data"],
  ["Cookie Policy and privacy choices", "/legal/cookie"],
  ["Support Policy", "/legal/support"],
];

const productLinks: [string, string][] = [
  ["Explore education", "#discover"],
  ["Get access", "#public-access"],
  ["Pricing", "#pricing"],
  ["Find a School", "/schools"],
  ["Login", "/login"],
  ["Contact support", "/contact"],
];

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer id="about" className="scroll-mt-16 bg-forest text-white lg:scroll-mt-20">
      <div className="kerb" aria-hidden="true" />
      <div className="mx-auto max-w-7xl px-5 py-14 md:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="text-lg font-bold">BIG SCHOOLS</div>
            <p className="mt-2 max-w-md text-sm text-white/70">
              A comprehensive digital platform for educational institution management.
            </p>
            <p className="mt-3 text-sm font-semibold text-gold">A product of Aidomex Group Ltd</p>
            <address className="mt-2 space-y-1 text-sm not-italic text-white/70">
              <p>Corporate website: <a href="https://www.aidomexgroup.com" target="_blank" rel="noreferrer noopener" className="underline hover:text-white">www.aidomexgroup.com</a></p>
              <p>P.O. Box 118472, Wakiso, Uganda.</p>
              <p>Telephone: <a href="tel:0709998327" className="underline hover:text-white">0709998327</a></p>
              <p>Email: <a href="mailto:info@bigschools.space" className="underline hover:text-white">info@bigschools.space</a></p>
            </address>
          </div>
          <nav aria-label="Product">
            <h4 className="text-sm font-semibold text-white">Product</h4>
            <ul className="mt-4 space-y-2.5 text-sm text-white/70">
              {productLinks.map(([label, href]) => (
                <li key={label}><a href={href} className="transition hover:text-white">{label}</a></li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Legal">
            <h4 className="text-sm font-semibold text-white">Legal</h4>
            <ul className="mt-4 space-y-2.5 text-sm text-white/70">
              {legalLinks.map(([label, href]) => (
                <li key={label}><a href={href} className="transition hover:text-white">{label}</a></li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="mt-12 flex flex-col gap-2 border-t border-white/15 pt-6 text-xs text-white/55 md:flex-row md:justify-between">
          <span>© {year} Aidomex Group Ltd. All rights reserved. BIG SCHOOLS is a proprietary product of Aidomex Group Ltd.</span>
          <span>Uganda-first. Globally ready.</span>
        </div>
      </div>
    </footer>
  );
}
