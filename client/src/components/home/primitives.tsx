import Icon, { type IconName } from "./Icon";

export function Eyebrow({ children, tone = "gold" }: { children: React.ReactNode; tone?: "gold" | "emerald" }) {
  return (
    <p className={`flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] ${tone === "gold" ? "text-gold" : "text-emerald"}`}>
      <span className="textile-rule w-8" aria-hidden="true" />
      {children}
    </p>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = "left",
  light = false,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  intro?: React.ReactNode;
  align?: "left" | "center";
  light?: boolean;
}) {
  return (
    <div className={`${align === "center" ? "mx-auto max-w-3xl text-center" : "max-w-2xl"}`}>
      {eyebrow && (
        <div className={align === "center" ? "flex justify-center" : ""}>
          <Eyebrow tone={light ? "gold" : "emerald"}>{eyebrow}</Eyebrow>
        </div>
      )}
      <h2
        className={`mt-4 text-[clamp(1.85rem,3.6vw,2.75rem)] font-extrabold leading-[1.1] tracking-[-0.02em] ${
          light ? "text-white" : "text-brand"
        }`}
      >
        {title}
      </h2>
      {intro && (
        <p className={`mt-4 text-[15px] leading-relaxed ${light ? "text-white/75" : "text-text-muted"}`}>
          {intro}
        </p>
      )}
    </div>
  );
}

export function FeatureLine({ children, tone = "emerald" }: { children: React.ReactNode; tone?: "emerald" | "gold" | "light" }) {
  const color = tone === "light" ? "text-gold" : tone === "gold" ? "text-gold" : "text-emerald";
  return (
    <li className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-text-muted">
      <Icon name="check" className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
      <span>{children}</span>
    </li>
  );
}

export function IconBadge({ name, tone = "emerald" }: { name: IconName; tone?: "emerald" | "gold" | "brand" }) {
  const styles =
    tone === "gold"
      ? "bg-gold-soft text-[#8a6420]"
      : tone === "brand"
        ? "bg-brand-soft text-brand"
        : "bg-emerald-soft text-emerald";
  return (
    <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${styles}`}>
      <Icon name={name} className="h-5 w-5" />
    </span>
  );
}
