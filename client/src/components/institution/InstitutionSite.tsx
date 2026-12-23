import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { safeHtml } from "../../lib/safeHtml";
import { RICH_FIELDS } from "../../../../shared/rich-text.js";
import type { RichColumn } from "../../../../shared/rich-text.js";

type Asset = { id: string; kind?: string; url?: string; caption?: string | null; description?: string | null; altText?: string | null; category?: string | null; isCover?: boolean; width?: number | null; height?: number | null; fileName?: string | null };

export type InstitutionSchool = any;

const FONT_STACKS: Record<string, string> = {
  manrope: '"Manrope", "Inter", ui-sans-serif, system-ui, sans-serif',
  inter: '"Inter", ui-sans-serif, system-ui, sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  merriweather: 'Merriweather, Georgia, serif',
  system: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
};

function Rich({ html, className = "" }: { html: unknown; className?: string }) {
  const clean = safeHtml(html);
  if (!clean) return null;
  return <div className={`institution-rich ${className}`} dangerouslySetInnerHTML={{ __html: clean }} />;
}

/** Cleaned first, so a field with only blank lines does not make an empty section. */
function cleanFields(column: RichColumn, values: any): any {
  const out = { ...values };
  for (const field of Object.keys(RICH_FIELDS[column])) out[field] = safeHtml(out[field]);
  return out;
}

function socialItems(social: any): { label: string; url: string }[] {
  if (!social) return [];
  const keys: [string, string][] = [
    ["facebook", "Facebook"], ["instagram", "Instagram"], ["linkedin", "LinkedIn"],
    ["youtube", "YouTube"], ["tiktok", "TikTok"], ["x", "X"], ["whatsapp", "WhatsApp"],
  ];
  const links = keys.filter(([k]) => social[k]).map(([k, label]) => ({ label, url: social[k] }));
  if (Array.isArray(social.otherLinks)) {
    for (const item of social.otherLinks) {
      if (item?.url && item?.label) links.push({ label: item.label, url: item.url });
    }
  }
  return links;
}

export default function InstitutionSite({
  school,
  courses = [],
  resolveMedia,
  inquirySlot,
  preview = false,
  mode = "desktop",
}: {
  school: InstitutionSchool;
  courses?: any[];
  resolveMedia?: (asset: Asset | null | undefined) => string;
  inquirySlot?: ReactNode;
  preview?: boolean;
  mode?: "desktop" | "mobile";
}) {
  if (!school) return null;
  const b = school.branding || {};
  const general = school.general || {};
  const about = cleanFields("about_json", school.about);
  const academics = school.academics || {};
  const admissions = cleanFields("admissions_profile_json", school.admissions);
  const social = school.social || {};
  const page = school.page || {};
  const primary = b.primaryColor || "#092C70";
  const secondary = b.secondaryColor || "#0753C8";
  const accent = b.accentColor || "#F9B900";
  const font = FONT_STACKS[b.fontPreference || "manrope"] || FONT_STACKS.manrope;
  const mediaUrl = (asset: Asset | null | undefined): string => {
    if (!asset) return "";
    if (resolveMedia) return resolveMedia(asset);
    return asset.url || "";
  };
  const logo = mediaUrl(b.logo);
  const emblem = mediaUrl(b.emblem);
  const cover = mediaUrl(b.cover) || (Array.isArray(school.gallery) && school.gallery[0] ? mediaUrl(school.gallery[0]) : "");
  const background = mediaUrl(b.background);
  const gallery: Asset[] = Array.isArray(school.gallery) ? school.gallery : [];
  const hidden = new Set<string>(Array.isArray(page.hiddenSections) ? page.hiddenSections : []);
  const order: string[] = Array.isArray(page.sections) && page.sections.length
    ? page.sections
    : ["hero", "introduction", "about", "mission", "academics", "facilities", "gallery", "leadership", "admissions", "contact", "social"];
  const visible = (key: string) => !hidden.has(key);
  const name = school.name || general.name || "Institution";
  const tagline = school.tagline || b.tagline || general.tagline || "";
  const motto = school.motto || b.motto || "";
  const sectionWrap = "mx-auto w-full max-w-6xl px-5 py-12 md:px-8 md:py-16";
  const renderers: Record<string, () => ReactNode> = {
    hero: renderHero,
    introduction: renderIntroduction,
    about: renderAbout,
    mission: renderMission,
    academics: renderAcademics,
    facilities: renderFacilities,
    gallery: renderGallery,
    leadership: renderLeadership,
    admissions: renderAdmissions,
    contact: renderContact,
    social: renderSocial,
  };

  /** The one answer to "is this section on the page?", for every link to it. */
  const shown = (key: string): boolean => visible(key) && !!renderers[key]?.();
  const ctaWanted = school.cta || computeCta(school);
  // "#contact" and "#enquiry" are both inside the contact section.
  const cta = ctaWanted?.href?.startsWith("#") && !shown("contact") ? { ...ctaWanted, href: null } : ctaWanted;
  const socials = socialItems(social);
  const applyInternal = cta?.href && cta.href.startsWith("/") && !preview;

  const styleVars = {
    "--inst-primary": primary,
    "--inst-secondary": secondary,
    "--inst-accent": accent,
    "--inst-font": font,
  } as CSSProperties;

  const headerIsDark = b.headerStyle === "dark" || b.headerStyle === "brand";
  const headerBg = b.headerStyle === "brand" ? primary : b.headerStyle === "dark" ? "#0F1B33" : "#FFFFFF";
  const headerText = headerIsDark ? "#FFFFFF" : "#17243B";

  function renderHero() {
    const hasContent = cover || name;
    if (!hasContent) return null;
    return (
      <section id="hero" className="relative overflow-hidden" style={{ background: cover ? undefined : background ? `url(${background}) center/cover` : `linear-gradient(135deg, ${primary}, ${secondary})` }}>
        {cover ? (
          <img src={cover} alt={`${name} campus`} className="absolute inset-0 h-full w-full object-cover" loading="eager" />
        ) : null}
        <div className="absolute inset-0" style={{ background: (cover || background) ? `linear-gradient(90deg, ${primary}E6 0%, ${primary}80 55%, ${primary}33 100%)` : undefined }} />
        <div className="relative mx-auto flex min-h-[360px] max-w-6xl flex-col justify-end px-5 py-16 text-white md:min-h-[460px] md:px-8 md:py-20">
          <div className="max-w-2xl">
            {emblem || logo ? (
              <div className="mb-6 inline-flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-lg">
                <img src={logo || emblem} alt={`${name} logo`} className="h-full w-full object-contain" />
              </div>
            ) : null}
            <p className="text-xs font-bold uppercase tracking-[0.22em]" style={{ color: accent }}>{general.institutionType ? String(general.institutionType).replace(/_/g, " ") : "Education institution"}</p>
            <h1 className="mt-3 text-[clamp(2rem,5vw,3.8rem)] font-extrabold leading-[1.05] tracking-[-0.025em] text-white">{name}</h1>
            {tagline ? <p className="mt-4 text-lg font-medium leading-relaxed text-white/95 md:text-xl">{tagline}</p> : null}
            {motto ? <p className="mt-2 text-sm font-medium text-white/85">“{motto}”</p> : null}
            <div className="mt-7 flex flex-wrap gap-3">
              {cta?.href ? (
                applyInternal ? (
                  <Link to={cta.href} className="rounded-full px-6 py-3 text-sm font-bold shadow-sm" style={{ background: accent, color: "#17243B" }}>{cta.label}</Link>
                ) : (
                  <a href={cta.href.startsWith("#") ? cta.href : cta.href} target={cta.href.startsWith("#") ? undefined : "_blank"} rel={cta.href.startsWith("#") ? undefined : "noopener noreferrer"} className="rounded-full px-6 py-3 text-sm font-bold shadow-sm" style={{ background: accent, color: "#17243B" }}>{cta.label}</a>
                )
              ) : null}
              {shown("contact") ? <a href="#contact" className="rounded-full border border-white/60 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20">{preview ? "Contact" : "Contact us"}</a> : null}
            </div>
          </div>
        </div>
      </section>
    );
  }

  function renderIntroduction() {
    const intro = about.shortIntro || school.description;
    if (!intro) return null;
    return (
      <section id="introduction" className={sectionWrap}>
        <div className="max-w-4xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Welcome</p>
          <p className="mt-3 text-xl leading-relaxed text-slate-700 md:text-2xl">{intro}</p>
        </div>
      </section>
    );
  }

  function renderAbout() {
    const has = about.fullDescription || about.history || about.foundingStory || about.educationalPhilosophy;
    if (!has) return null;
    return (
      <section id="about" className="bg-[#F5F8FD]">
        <div className={sectionWrap}>
          <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>About us</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">Who we are</h2>
              <Rich html={about.fullDescription} className="mt-5 text-base leading-7 text-slate-700" />
              <Rich html={about.history} className="mt-4 text-base leading-7 text-slate-700" />
            </div>
            <div className="space-y-4">
              {about.foundingStory ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h3 className="text-base font-bold text-slate-900">Our founding story</h3>
                  <Rich html={about.foundingStory} className="mt-2 text-sm leading-6 text-slate-600" />
                </div>
              ) : null}
              {about.educationalPhilosophy ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h3 className="text-base font-bold text-slate-900">Our educational philosophy</h3>
                  <Rich html={about.educationalPhilosophy} className="mt-2 text-sm leading-6 text-slate-600" />
                </div>
              ) : null}
              {general.yearEstablished ? <p className="text-sm font-medium text-slate-500">Established in {general.yearEstablished}</p> : null}
            </div>
          </div>
        </div>
      </section>
    );
  }

  function renderMission() {
    const has = about.mission || about.vision || about.coreValues;
    if (!has) return null;
    return (
      <section id="mission" className={sectionWrap}>
        <div className="grid gap-5 md:grid-cols-3">
          {about.mission ? (
            <div className="rounded-2xl p-6 text-white shadow-sm" style={{ background: primary }}>
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>Mission</p>
              <Rich html={about.mission} className="mt-3 text-base leading-7 text-white" />
            </div>
          ) : null}
          {about.vision ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Vision</p>
              <Rich html={about.vision} className="mt-3 text-base leading-7 text-slate-700" />
            </div>
          ) : null}
          {about.coreValues ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Core values</p>
              <Rich html={about.coreValues} className="mt-3 text-base leading-7 text-slate-700" />
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  function renderAcademics() {
    const levels = Array.isArray(academics.educationLevels) ? academics.educationLevels : [];
    const depts = Array.isArray(academics.departments) ? academics.departments : [];
    const subjects = Array.isArray(academics.subjects) ? academics.subjects : [];
    const programmes = Array.isArray(academics.programmes) ? academics.programmes : [];
    const quals = Array.isArray(academics.qualifications) ? academics.qualifications : [];
    const modes = Array.isArray(academics.studyModes) ? academics.studyModes : [];
    const faculties = Array.isArray(academics.faculties) ? academics.faculties : [];
    const trades = Array.isArray(academics.trades) ? academics.trades : [];
    const clinical = Array.isArray(academics.clinicalSpecializations) ? academics.clinicalSpecializations : [];
    const has = academics.curriculum || academics.examinations || levels.length || depts.length || subjects.length || programmes.length || quals.length || modes.length || faculties.length || trades.length || clinical.length || (Array.isArray(courses) && courses.length);
    if (!has || academics.showOfferings === false) return null;
    const groups: { label: string; items: string[] }[] = [
      { label: "Education levels", items: levels },
      { label: "Faculties", items: faculties },
      { label: "Departments", items: depts },
      { label: "Programmes", items: programmes },
      { label: "Subjects", items: subjects.slice(0, 30) },
      { label: "Trades and specialisations", items: trades },
      { label: "Clinical specialisations", items: clinical },
      { label: "Qualifications", items: quals },
      { label: "Study modes", items: modes },
    ].filter((g) => g.items.length > 0);
    return (
      <section id="academics" className="bg-[#F5F8FD]">
        <div className={sectionWrap}>
          <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Academics</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">Academic programmes and offerings</h2>
          {(academics.curriculum || academics.examinations) ? (
            <div className="mt-5 flex flex-wrap gap-3 text-sm text-slate-700">
              {academics.curriculum ? <div className="rounded-xl border border-slate-200 bg-white px-4 py-3"><span className="font-semibold text-slate-900">Curriculum:</span> {academics.curriculum}</div> : null}
              {academics.examinations ? <div className="rounded-xl border border-slate-200 bg-white px-4 py-3"><span className="font-semibold text-slate-900">Examinations:</span> {academics.examinations}</div> : null}
            </div>
          ) : null}
          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {groups.map((g) => (
              <div key={g.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">{g.label}</h3>
                <ul className="mt-3 space-y-1.5 text-sm leading-6 text-slate-700">
                  {g.items.map((item, i) => <li key={`${item}-${i}`} className="flex gap-2"><span aria-hidden="true" style={{ color: secondary }}>•</span><span>{item}</span></li>)}
                </ul>
              </div>
            ))}
            {Array.isArray(courses) && courses.length > 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:col-span-2 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">Public courses and learning</h3>
                  {!preview && school.slug ? <Link to={`/schools/${school.slug}/lms`} className="text-sm font-semibold underline" style={{ color: secondary }}>Open the public learning page</Link> : null}
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {courses.slice(0, 6).map((c: any) => (
                    <div key={c.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="font-semibold text-slate-900">{c.title}</p>
                      {c.description ? <p className="mt-1 text-sm leading-6 text-slate-600">{c.description}</p> : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  function renderFacilities() {
    const hasText = about.facilities;
    const categories = [...new Set(gallery.map((g) => g.category).filter(Boolean))] as string[];
    if (!hasText && categories.length === 0) return null;
    return (
      <section id="facilities" className={sectionWrap}>
        <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Campus and facilities</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">A place to learn, live and grow</h2>
        {hasText ? <Rich html={about.facilities} className="mt-5 max-w-4xl text-base leading-7 text-slate-700" /> : null}
        {categories.length > 0 ? (
          <div className="mt-6 flex flex-wrap gap-2">
            {categories.map((c) => <span key={c} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">{c}</span>)}
          </div>
        ) : null}
      </section>
    );
  }

  function renderGallery() {
    if (!gallery.length) return null;
    return (
      <section id="gallery" className="bg-[#F5F8FD]">
        <div className={sectionWrap}>
          <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Gallery</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">Life on campus</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {gallery.map((item) => {
              const url = mediaUrl(item);
              if (!url) return null;
              return (
                <figure key={item.id} className={`overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${item.isCover ? "sm:col-span-2" : ""}`}>
                  <img src={url} alt={item.altText || item.caption || `${name} campus`} loading="lazy" className="h-56 w-full object-cover md:h-64" />
                  {(item.caption || item.description) ? (
                    <figcaption className="p-4">
                      {item.caption ? <p className="text-sm font-semibold text-slate-900">{item.caption}</p> : null}
                      {item.description ? <p className="mt-1 text-sm leading-6 text-slate-600">{item.description}</p> : null}
                    </figcaption>
                  ) : null}
                </figure>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  function renderLeadership() {
    if (!about.leadershipIntro && !about.welcomeMessage) return null;
    return (
      <section id="leadership" className={sectionWrap}>
        <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm md:p-10">
          <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Leadership</p>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">A welcome from our leadership</h2>
          <Rich html={about.leadershipIntro} className="mt-5 text-base leading-7 text-slate-700" />
          <Rich html={about.welcomeMessage} className="mt-4 text-base leading-7 text-slate-700" />
        </div>
      </section>
    );
  }

  function renderAdmissions() {
    const intakes = Array.isArray(school.intakes) ? school.intakes : [];
    const has = admissions.intro || admissions.requirements || admissions.entryLevels || admissions.instructions || admissions.contactPhone || admissions.contactEmail || admissions.openingDate || admissions.closingDate || admissions.prospectus || intakes.length || cta?.href;
    if (!has) return null;
    const prospectusUrl = mediaUrl(admissions.prospectus);
    return (
      <section id="admissions" className="text-white" style={{ background: `linear-gradient(135deg, ${primary}, ${secondary})` }}>
        <div className={sectionWrap}>
          <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>Admissions</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white md:text-4xl">Join our community</h2>
              <Rich html={admissions.intro} className="mt-4 text-base leading-7 text-white/90" />
              <Rich html={admissions.requirements} className="mt-3 text-sm leading-6 text-white/85" />
              {admissions.entryLevels ? <p className="mt-3 text-sm text-white/90"><span className="font-semibold">Entry levels:</span> {admissions.entryLevels}</p> : null}
              <Rich html={admissions.instructions} className="mt-3 text-sm leading-6 text-white/85" />
              {(admissions.openingDate || admissions.closingDate) ? (
                <p className="mt-4 text-sm font-medium text-white/95">
                  {admissions.openingDate ? `Applications open: ${admissions.openingDate}` : ""}{admissions.openingDate && admissions.closingDate ? " · " : ""}{admissions.closingDate ? `Closing date: ${admissions.closingDate}` : ""}
                </p>
              ) : null}
              <div className="mt-7 flex flex-wrap gap-3">
                {cta?.href ? (
                  applyInternal ? (
                    <Link to={cta.href} className="rounded-full px-6 py-3 text-sm font-bold" style={{ background: accent, color: "#17243B" }}>{cta.label}</Link>
                  ) : (
                    <a href={cta.href} target={cta.href.startsWith("#") ? undefined : "_blank"} rel={cta.href.startsWith("#") ? undefined : "noopener noreferrer"} className="rounded-full px-6 py-3 text-sm font-bold" style={{ background: accent, color: "#17243B" }}>{cta.label}</a>
                  )
                ) : null}
                {!preview && school.slug && admissions.admissionsOpen ? (
                  <Link to={`/schools/${school.slug}/apply`} className="rounded-full border border-white/60 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10">Apply for admission</Link>
                ) : null}
                {prospectusUrl ? (
                  <a href={prospectusUrl} className="rounded-full border border-white/60 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10">Download prospectus</a>
                ) : null}
              </div>
            </div>
            <div className="space-y-4 rounded-2xl bg-white/10 p-5 backdrop-blur">
              <h3 className="text-base font-bold text-white">Admissions office</h3>
              {admissions.contactName ? <p className="text-sm text-white/90">{admissions.contactName}</p> : null}
              {admissions.contactPhone ? <p className="text-sm text-white/90"><a className="underline" href={`tel:${admissions.contactPhone}`}>{admissions.contactPhone}</a></p> : null}
              {admissions.contactEmail ? <p className="text-sm text-white/90"><a className="underline" href={`mailto:${admissions.contactEmail}`}>{admissions.contactEmail}</a></p> : null}
              {intakes.length > 0 ? (
                <div className="space-y-2 pt-2">
                  {intakes.map((i: any) => (
                    <div key={i.id} className="rounded-xl bg-white/10 p-3 text-sm text-white/90">
                      <p className="font-semibold text-white">{i.name}{i.term ? ` · ${i.term}` : ""}</p>
                      {i.openDate || i.closeDate ? <p className="text-xs text-white/75">{i.openDate ? `Opens ${i.openDate}` : ""}{i.openDate && i.closeDate ? " · " : ""}{i.closeDate ? `Closes ${i.closeDate}` : ""}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    );
  }

  function renderContact() {
    const address = general.physicalAddress || school.address || "";
    const phone = general.officialPhone || school.contactPhone || "";
    const email = general.officialEmail || school.contactEmail || "";
    const location = [general.municipality, general.district, general.region, general.country || school.country].filter(Boolean).join(", ");
    const has = address || phone || email || general.website || location || general.postalAddress;
    if (!has && !inquirySlot && !preview) return null;
    return (
      <section id="contact" className={sectionWrap}>
        <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: secondary }}>Contact</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 md:text-4xl">Get in touch</h2>
        <div className="mt-6 grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="space-y-3 text-sm leading-6 text-slate-700">
            {address ? <p><span className="font-semibold text-slate-900">Address:</span><br />{address}</p> : null}
            {general.postalAddress ? <p><span className="font-semibold text-slate-900">Postal address:</span><br />{general.postalAddress}</p> : null}
            {location ? <p><span className="font-semibold text-slate-900">Location:</span><br />{location}</p> : null}
            {phone ? <p><span className="font-semibold text-slate-900">Phone:</span> <a className="underline" href={`tel:${phone}`}>{phone}</a>{general.altPhone ? ` / ${general.altPhone}` : ""}</p> : null}
            {email ? <p><span className="font-semibold text-slate-900">Email:</span> <a className="underline" href={`mailto:${email}`}>{email}</a></p> : null}
            {general.website ? <p><span className="font-semibold text-slate-900">Website:</span> <a className="underline" href={general.website} target="_blank" rel="noopener noreferrer">{general.website}</a></p> : null}
          </div>
          <div id="enquiry" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-[#F5F8FD] p-5 md:p-6">
            {inquirySlot || (
              <div>
                <h3 className="text-lg font-bold text-slate-900">Send an enquiry</h3>
                <p className="mt-1 text-sm text-slate-600">Visitors can send a message directly to the institution from this page.</p>
                <div className="mt-4 grid gap-2">
                  <div className="h-10 rounded-lg border border-slate-200 bg-white" />
                  <div className="h-10 rounded-lg border border-slate-200 bg-white" />
                  <div className="h-24 rounded-lg border border-slate-200 bg-white" />
                  <div className="h-10 w-32 rounded-lg" style={{ background: primary }} />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  function renderSocial() {
    if (!socials.length) return null;
    return (
      <section id="social" className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 py-8 md:px-8">
          <p className="text-sm font-bold text-slate-900">Follow us</p>
          {socials.map((s) => <a key={`${s.label}-${s.url}`} href={s.url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{s.label}</a>)}
        </div>
      </section>
    );
  }

  return (
    <div style={styleVars} className={`institution-site w-full bg-white ${mode === "mobile" ? "text-[15px]" : ""}`} data-preview={preview ? "true" : undefined}>
      <style>{`
        .institution-site { font-family: var(--inst-font); }
        .institution-rich p { margin: 0.65rem 0; }
        .institution-rich p:first-child { margin-top: 0; }
        .institution-rich p:last-child { margin-bottom: 0; }
        .institution-rich h2, .institution-rich h3, .institution-rich h4 { font-weight: 800; color: inherit; margin: 0.9rem 0 0.4rem; line-height: 1.25; }
        .institution-rich h2 { font-size: 1.35rem; }
        .institution-rich h3 { font-size: 1.15rem; }
        .institution-rich ul, .institution-rich ol { padding-left: 1.25rem; margin: 0.6rem 0; }
        .institution-rich ul { list-style: disc; }
        .institution-rich ol { list-style: decimal; }
        .institution-rich a { text-decoration: underline; }
        .institution-rich blockquote { border-left: 3px solid var(--inst-accent); padding-left: 1rem; margin: 0.8rem 0; font-style: italic; }
      `}</style>

      <header className="sticky top-0 z-30 border-b border-black/5 shadow-sm" style={{ background: headerBg, color: headerText }}>
        {!preview && school.slug ? (
          <nav aria-label="Your account" className="mx-auto flex max-w-6xl items-center justify-end gap-2 px-5 pt-3 text-sm font-semibold md:px-8">
            <Link to={`/schools/${school.slug}/request-access`} className="flex-1 rounded-full border border-current px-4 py-2 text-center sm:flex-none">Request parent access</Link>
            <Link to={`/schools/${school.slug}/login`} className="flex-none rounded-full px-5 py-2 text-center" style={headerIsDark ? { background: "#FFFFFF", color: "#17243B" } : { background: primary, color: "#FFFFFF" }}>Sign in</Link>
          </nav>
        ) : null}
        <div className={`mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 py-3 md:px-8 ${b.logoPresentation === "center" ? "justify-center text-center" : "justify-between"}`}>
          <Link to={school.slug ? `/schools/${school.slug}` : "#"} className="flex min-w-0 items-center gap-3">
            {logo ? (
              <img src={logo} alt={`${name} logo`} className="h-11 w-11 shrink-0 rounded-lg bg-white object-contain p-1" />
            ) : (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-base font-extrabold" style={{ background: accent, color: "#17243B" }}>{name.slice(0, 2).toUpperCase()}</span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-base font-extrabold leading-tight md:text-lg" style={{ color: headerText }}>{name}</span>
              {tagline ? <span className="block truncate text-[11px] font-medium uppercase tracking-wider opacity-70">{tagline}</span> : null}
            </span>
          </Link>
          {b.logoPresentation !== "center" ? (
            <nav className="flex flex-wrap items-center gap-1 text-sm font-medium" aria-label="Institution page sections">
              {shown("about") ? <a href="#about" className="rounded-lg px-3 py-2 hover:bg-black/5">About</a> : null}
              {shown("academics") ? <a href="#academics" className="rounded-lg px-3 py-2 hover:bg-black/5">Academics</a> : null}
              {shown("gallery") ? <a href="#gallery" className="rounded-lg px-3 py-2 hover:bg-black/5">Gallery</a> : null}
              {shown("contact") ? <a href="#contact" className="rounded-lg px-3 py-2 hover:bg-black/5">Contact</a> : null}
              {cta?.href ? (
                applyInternal ? <Link to={cta.href} className="ml-1 rounded-full px-4 py-2 text-sm font-bold" style={{ background: accent, color: "#17243B" }}>{cta.label}</Link>
                  : <a href={cta.href} target={cta.href.startsWith("#") ? undefined : "_blank"} rel={cta.href.startsWith("#") ? undefined : "noopener noreferrer"} className="ml-1 rounded-full px-4 py-2 text-sm font-bold" style={{ background: accent, color: "#17243B" }}>{cta.label}</a>
              ) : null}
            </nav>
          ) : null}
        </div>
      </header>

      <main>
        {order.map((key) => {
          if (!visible(key) || !renderers[key]) return null;
          return <div key={key}>{renderers[key]()}</div>;
        })}
      </main>

      <footer className="border-t border-slate-200 bg-[#0B1B36] text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 md:grid-cols-3 md:px-8">
          <div>
            <div className="flex items-center gap-3">
              {logo || emblem ? <img src={logo || emblem} alt={`${name} logo`} className="h-10 w-10 rounded-lg bg-white object-contain p-1" /> : null}
              <p className="text-lg font-extrabold text-white">{name}</p>
            </div>
            {tagline ? <p className="mt-3 max-w-xs text-sm leading-6 text-slate-300/80">{tagline}</p> : null}
            <p className="mt-3 text-xs text-slate-400">{general.ownershipCategory ? String(general.ownershipCategory).replace(/_/g, " ") : ""} {general.institutionType ? `· ${String(general.institutionType).replace(/_/g, " ")}` : ""}</p>
          </div>
          <div className="text-sm">
            <p className="font-bold uppercase tracking-wider text-white">Explore</p>
            <ul className="mt-3 space-y-2">
              {shown("about") ? <li><a href="#about" className="hover:text-white">About the institution</a></li> : null}
              {shown("admissions") ? <li><a href="#admissions" className="hover:text-white">Admissions</a></li> : null}
              {shown("contact") ? <li><a href="#contact" className="hover:text-white">Contact</a></li> : null}
              <li><Link to="/schools" className="hover:text-white">All institutions</Link></li>
            </ul>
          </div>
          <div className="text-sm">
            <p className="font-bold uppercase tracking-wider text-white">Contact</p>
            <ul className="mt-3 space-y-2">
              {general.officialPhone || school.contactPhone ? <li><a href={`tel:${general.officialPhone || school.contactPhone}`} className="hover:text-white">{general.officialPhone || school.contactPhone}</a></li> : null}
              {general.officialEmail || school.contactEmail ? <li><a href={`mailto:${general.officialEmail || school.contactEmail}`} className="hover:text-white">{general.officialEmail || school.contactEmail}</a></li> : null}
              {general.physicalAddress || school.address ? <li>{general.physicalAddress || school.address}</li> : null}
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 px-5 py-5 text-center text-xs text-slate-400 md:px-8">
          © {new Date().getFullYear()} {name}. All rights reserved. · Powered by{" "}
          {preview ? <span className="font-semibold text-slate-300">BIG SCHOOLS</span> : <Link to="/" className="font-semibold text-slate-300 hover:text-white">BIG SCHOOLS</Link>}
          , a product of Aidomex Group Ltd.
        </div>
      </footer>
    </div>
  );
}

export function computeCta(school: any): { type: string; label: string; href: string | null } {
  const admissions = school.admissions || {};
  const type = admissions.ctaType || "apply";
  if (type === "apply") {
    const href = school.admissionsOpen
      ? `/schools/${school.slug}/apply`
      : (admissions.applicationUrl || null);
    return { type, label: admissions.ctaLabel || "Apply for admission", href };
  }
  if (type === "request_info" || type === "contact_admissions") {
    return {
      type,
      label: admissions.ctaLabel || (type === "request_info" ? "Request information" : "Contact admissions"),
      href: "#enquiry",
    };
  }
  if (type === "visit") {
    return { type, label: admissions.ctaLabel || "Visit our institution", href: admissions.ctaUrl || "#contact" };
  }
  return { type: "none", label: "", href: null };
}
