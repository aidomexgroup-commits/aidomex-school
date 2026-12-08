import type { HTMLAttributes, ReactNode } from "react";

export default function Card({ className = "", children, ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div
      {...props}
      className={`bg-surface rounded-[var(--radius-card)] shadow-[var(--shadow-card)] border border-border/60 ${className}`}
    >
      {children}
    </div>
  );
}
