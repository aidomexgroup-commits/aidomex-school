export default function BrandLogo({ size = "md", tone = "brand" }: { size?: "sm" | "md" | "lg"; tone?: "brand" | "light" | "onGold" }) {
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg";
  const titleColor = tone === "light" ? "text-white" : "text-brand";
  const subColor = tone === "light" ? "text-indigo-200" : tone === "onGold" ? "text-brand-dark" : "text-text-muted";
  return (
    <div className="flex items-center gap-2">
      <div className="w-9 h-9 rounded-xl bg-brand flex items-center justify-center text-white font-bold shadow-sm">
        B
      </div>
      <div className="leading-tight">
        <div className={`${text} font-bold ${titleColor}`}>BIG SCHOOLS</div>
        <div className={`${size === "sm" ? "hidden min-[420px]:block " : ""}text-[10px] uppercase tracking-widest ${subColor}`}>The Complete School Operating System</div>
      </div>
    </div>
  );
}
