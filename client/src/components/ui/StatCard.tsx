import type { ReactNode } from "react";
import Card from "./Card";

export default function StatCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode }) {
  return (
    <Card className="rounded-[var(--radius-card)] border border-border/70 p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-text-muted">{label}</p>
          <p className="mt-2 text-3xl font-bold text-brand">{value}</p>
          {hint && <p className="mt-1 text-xs text-text-muted">{hint}</p>}
        </div>
        {icon && <div className="text-brand/70">{icon}</div>}
      </div>
    </Card>
  );
}
