import type { InputHTMLAttributes } from "react";

export default function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-lg border border-border bg-white px-3 py-2 text-sm placeholder:text-text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 outline-none transition ${props.className || ""}`}
    />
  );
}
