import { SectionHeading } from "./primitives";
import Icon from "./Icon";

const items = [
  { name: "Tenant isolation by default", icon: "shield" as const },
  { name: "Role-based access control", icon: "key" as const },
  { name: "Audit trails", icon: "audit" as const },
  { name: "Encrypted secrets", icon: "lock" as const },
  { name: "MFA for privileged roles", icon: "mfa" as const },
  { name: "Private file access", icon: "file" as const },
  { name: "Backups and recovery", icon: "backup" as const },
  { name: "Privacy by design", icon: "privacy" as const },
];

export default function SecuritySection() {
  return (
    <section id="security" className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Security"
          title="Security and Data Protection"
          intro="The platform is designed so that tenant isolation, permissions and data protection are built in rather than bolted on."
          align="center"
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((x) => (
            <div key={x.name} className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border/70 bg-surface p-5 shadow-[var(--shadow-card)]">
              <Icon name={x.icon} className="mt-0.5 h-5 w-5 shrink-0 text-emerald" />
              <span className="text-sm font-medium text-brand">{x.name}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
