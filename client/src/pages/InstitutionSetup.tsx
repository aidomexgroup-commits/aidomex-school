import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, apiBlob, apiForm } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import Badge from "../components/ui/Badge";
import InstitutionSite from "../components/institution/InstitutionSite";
import { safeHtml, textOfRich } from "../lib/safeHtml";

const STEPS = [
  { key: "general", title: "General information", help: "Official name, classification, location and contacts." },
  { key: "branding", title: "Brand identity", help: "Logo, cover photo, colours and typography." },
  { key: "about", title: "About the institution", help: "Introduction, story, mission and leadership." },
  { key: "gallery", title: "Campus and gallery", help: "Facilities description and photo gallery." },
  { key: "academics", title: "Academic identity", help: "Programmes and offerings drawn from your workspace." },
  { key: "admissions", title: "Admissions and enquiries", help: "Requirements, contacts and public call-to-action." },
  { key: "social", title: "Social media", help: "Official social channels and website links." },
  { key: "publish", title: "Preview and publish", help: "Arrange sections, preview on desktop and mobile, then publish." },
];

const COUNTRIES = [
  { code: "Uganda", regions: ["Central", "Eastern", "Northern", "Western", "Kampala"], districts: ["Kampala", "Wakiso", "Mukono", "Jinja", "Entebbe", "Mbarara", "Gulu", "Lira", "Mbale", "Masaka", "Fort Portal", "Arua", "Hoima", "Soroti", "Kabale", "Mityana", "Iganga", "Tororo", "Busia", "Kasese"] },
  { code: "Kenya", regions: ["Central", "Coast", "Eastern", "Nairobi", "North Eastern", "Nyanza", "Rift Valley", "Western"], districts: ["Nairobi", "Mombasa", "Kisumu", "Nakuru", "Eldoret", "Thika"] },
  { code: "Tanzania", regions: ["Arusha", "Dar es Salaam", "Dodoma", "Mwanza", "Mbeya", "Tanga"], districts: ["Dar es Salaam", "Arusha", "Mwanza", "Dodoma"] },
  { code: "Rwanda", regions: ["Kigali", "Northern", "Southern", "Eastern", "Western"], districts: ["Kigali", "Huye", "Musanze", "Rubavu"] },
  { code: "South Sudan", regions: ["Central Equatoria", "Eastern Equatoria", "Jonglei", "Lakes", "Warrap", "Western Equatoria", "Western Bahr el Ghazal", "Northern Bahr el Ghazal", "Unity", "Upper Nile"], districts: ["Juba", "Wau", "Malakal"] },
  { code: "Other", regions: [], districts: [] },
];

const GALLERY_CATEGORIES = [
  "Campus and buildings", "Classrooms", "Laboratories", "Libraries", "Computer laboratories",
  "Sports and recreation", "Student accommodation", "Dining facilities", "Medical and health facilities",
  "Workshops and technical facilities", "Events and extracurricular activities", "Other facilities",
];

const COLORS = ["#092C70", "#0753C8", "#0F766E", "#166534", "#7C2D12", "#7E22CE", "#B91C1C", "#17243B"];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function hexContrastWarning(primary: string): boolean {
  const h = (primary || "#092C70").replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
  const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const l = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return (1.05 / (l + 0.05)) < 4.5;
}

function lines(value: string): string[] {
  return value.split("\n").map((s) => s.trim()).filter(Boolean);
}

function imageSize(file: File): Promise<{ width: number; height: number } | null> {
  if (file.type === "image/svg+xml") return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

function previewSchool(profile: any) {
  return {
    ...profile,
    name: profile.general?.name || profile.name,
    shortName: profile.general?.shortName,
    tagline: profile.branding?.tagline,
    motto: profile.branding?.motto,
    branding: profile.branding || {},
    general: profile.general || {},
    about: profile.about || {},
    academics: profile.academics || {},
    admissions: profile.admissions || {},
    admissionsOpen: !!profile.admissions?.admissionsOpen,
    social: profile.social || {},
    page: profile.page || {},
    gallery: profile.gallery || [],
    address: profile.general?.physicalAddress,
    contactPhone: profile.general?.officialPhone,
    contactEmail: profile.general?.officialEmail,
    country: profile.general?.country,
  };
}

function localChecklist(profile: any) {
  const m = profile?.media || [];
  const hasKind = (kind: string) => m.some((a: any) => a.kind === kind);
  const g = profile?.general || {};
  const b = profile?.branding || {};
  const a = profile?.about || {};
  const ac = profile?.academics || {};
  const ad = profile?.admissions || {};
  const s = profile?.social || {};
  return [
    { key: "general", label: "General information", complete: !!(g.name && g.institutionType && g.country && (g.officialEmail || g.officialPhone)) },
    { key: "branding", label: "Brand identity", complete: !!(hasKind("logo") || b.tagline || b.motto) },
    { key: "about", label: "About the institution", complete: !!(a.shortIntro || a.fullDescription) },
    { key: "gallery", label: "Campus gallery", complete: (profile?.gallery || []).length > 0 },
    { key: "academics", label: "Academic identity", complete: !!(ac.curriculum || ac.educationLevels?.length || ac.programmes?.length || ac.subjects?.length) },
    { key: "admissions", label: "Admissions information", complete: !!(ad.intro || ad.contactEmail || ad.contactPhone) },
    { key: "social", label: "Social media", complete: !!(s.facebook || s.instagram || s.linkedin || s.youtube || s.tiktok || s.x || s.whatsapp || s.otherLinks?.length) },
    { key: "publish", label: "Publish public page", complete: profile?.page?.status === "published" },
  ];
}

const labelCls = "block text-sm font-medium text-text mb-1";
const inputCls = "w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text placeholder:text-slate-400 focus:border-brand focus:outline-none";
const areaCls = "w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text placeholder:text-slate-400 focus:border-brand focus:outline-none min-h-[88px]";

function RichField({ label, help, value, onChange, placeholder }: { label: string; help?: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(!textOfRich(value));
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) {
      ref.current.innerHTML = safeHtml(value);
      setEmpty(!textOfRich(value));
    }
  }, [value]);
  const exec = (cmd: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, arg);
    onChange(ref.current?.innerHTML || "");
    setEmpty(!textOfRich(ref.current?.innerHTML || ""));
  };
  const link = () => {
    const url = window.prompt("Link address (https://...)");
    if (url && /^(https?:|mailto:)/i.test(url.trim())) exec("createLink", url.trim());
  };
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="overflow-hidden rounded-lg border border-border bg-white focus-within:border-brand">
        <div className="flex flex-wrap gap-1 border-b border-border bg-muted px-2 py-1.5">
          {[
            ["B", "bold"], ["I", "italic"], ["U", "underline"], ["H3", "formatBlock", "h3"], ["• List", "insertUnorderedList"], ["1. List", "insertOrderedList"],
          ].map(([text, cmd, arg]) => (
            <button key={text} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => exec(cmd, arg)} className="rounded px-2 py-1 text-xs font-semibold text-text hover:bg-white" title={text}>{text}</button>
          ))}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={link} className="rounded px-2 py-1 text-xs font-semibold text-text hover:bg-white">Link</button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => exec("removeFormat")} className="rounded px-2 py-1 text-xs font-semibold text-text hover:bg-white">Clear</button>
        </div>
        <div className="relative">
          {empty ? <p className="pointer-events-none absolute left-3 top-2 text-sm text-slate-400">{placeholder || "Write here…"}</p> : null}
          <div ref={ref} contentEditable suppressContentEditableWarning role="textbox" aria-label={label} aria-multiline="true"
            onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
            className="institution-rich min-h-[110px] px-3 py-2 text-sm leading-6 text-text focus:outline-none"
            onInput={(e) => { const html = e.currentTarget.innerHTML; onChange(html); setEmpty(!textOfRich(html)); }} />
        </div>
      </div>
      {help ? <p className="mt-1 text-xs text-text-muted">{help}</p> : null}
    </div>
  );
}

function MediaSlot({
  kind, label, help, asset, accept = "image/jpeg,image/png,image/webp,image/svg+xml", previewUrl, onUploaded, onDelete, uploading, setUploading,
}: {
  kind: string; label: string; help?: string; asset: any; accept?: string; previewUrl?: string;
  onUploaded: (asset: any, file: File) => void; onDelete: (asset: any) => void; uploading: boolean; setUploading: (v: boolean) => void;
}) {
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  const handle = async (file: File | null | undefined) => {
    if (!file) return;
    setErr("");
    const isDoc = kind === "prospectus";
    const maxSize = isDoc ? 8 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxSize) { setErr(`File is larger than ${isDoc ? "8MB" : "5MB"}.`); return; }
    if (isDoc) {
      if (file.type !== "application/pdf") { setErr("Upload a PDF file."); return; }
    } else {
      if (!["image/jpeg", "image/png", "image/webp", "image/svg+xml"].includes(file.type)) { setErr("Use a JPEG, PNG, WebP or SVG image."); return; }
      const dims = await imageSize(file);
      if (dims && (dims.width > 12000 || dims.height > 12000)) { setErr("Image is larger than 12000 pixels on one side."); return; }
      if (dims && dims.width * dims.height > 64000000) { setErr("Image has too many pixels. Please resize it."); return; }
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", kind);
      const dims = isDoc ? null : await imageSize(file);
      if (dims) { form.append("width", String(dims.width)); form.append("height", String(dims.height)); }
      const res = await apiForm("/institution/media", form);
      onUploaded(res.asset, file);
    } catch (e: any) { setErr(e.message || "Upload failed."); }
    finally { setUploading(false); if (inputRef.current) inputRef.current.value = ""; }
  };

  return (
    <div className="rounded-xl border border-border bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-text">{label}</p>
          {help ? <p className="text-xs text-text-muted mt-0.5">{help}</p> : null}
        </div>
        {asset ? <button type="button" onClick={() => onDelete(asset)} className="text-xs font-medium text-red-600 hover:underline">Remove</button> : null}
      </div>
      {asset ? (
        <div className="mt-3 flex items-center gap-3">
          <div className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
            {previewUrl ? <img src={previewUrl} alt={asset.altText || label} className="h-full w-full object-contain" /> : <span className="text-xs text-text-muted">Loading…</span>}
          </div>
          <div className="min-w-0 text-xs text-text-muted">
            <p className="truncate font-medium text-text">{asset.fileName}</p>
            {asset.width && asset.height ? <p>{asset.width} × {asset.height}px</p> : null}
            <button type="button" onClick={() => inputRef.current?.click()} className="mt-1 font-semibold text-brand hover:underline">Replace file</button>
          </div>
        </div>
      ) : null}
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files?.[0]); }}
        className={`mt-3 flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-3 py-4 text-center transition ${drag ? "border-brand bg-brand-soft" : "border-border bg-muted/60"}`}
      >
        <p className="text-xs text-text-muted">Drag and drop a file here, or</p>
        <button type="button" disabled={uploading} onClick={() => inputRef.current?.click()} className="mt-1 text-xs font-semibold text-brand hover:underline disabled:opacity-50">
          {uploading ? "Uploading…" : asset ? "Choose a replacement" : "choose a file"}
        </button>
        <p className="mt-1 text-[11px] text-text-muted">{kind === "prospectus" ? "PDF, up to 8MB" : "JPEG, PNG, WebP or SVG, up to 5MB"}</p>
      </div>
      <input ref={inputRef} type="file" accept={accept} className="hidden" onChange={(e) => handle(e.target.files?.[0])} />
      {err ? <p className="mt-2 text-xs text-red-600">{err}</p> : null}
    </div>
  );
}

export default function InstitutionSetup() {
  const navigate = useNavigate();
  const { setTenant } = useAuth();
  const [profile, setProfile] = useState<any>(null);
  const [sources, setSources] = useState<any>({ classes: [], classLevels: [], subjects: [], departments: [], curricula: [], courses: [] });
  const [fonts, setFonts] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const urlsRef = useRef<string[]>([]);
  const [viewMode, setViewMode] = useState<"desktop" | "mobile">("desktop");
  const [slugInput, setSlugInput] = useState("");
  const [galleryCategory, setGalleryCategory] = useState(GALLERY_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState("");
  const [galleryCaption, setGalleryCaption] = useState("");
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [galleryError, setGalleryError] = useState("");

  const fetchAssetUrls = async (assets: any[]) => {
    const next: Record<string, string> = {};
    for (const asset of assets || []) {
      if (!asset?.id) continue;
      try {
        const blob = await apiBlob(`/institution/media/${asset.id}`);
        const url = URL.createObjectURL(blob);
        urlsRef.current.push(url);
        next[asset.id] = url;
      } catch { /* keep the placeholder */ }
    }
    setAssetUrls((prev) => ({ ...prev, ...next }));
  };

  const loadProfile = async () => {
    const data = await api("/institution/profile");
    setProfile(data.profile);
    setSlugInput(data.profile.slug || "");
    setSources(data.sources || {});
    setFonts(data.fonts || []);
    await fetchAssetUrls(data.profile.media || []);
  };

  useEffect(() => {
    loadProfile().catch((e: any) => setError(e.message || "Could not load the institution profile.")).finally(() => setLoading(false));
    return () => { for (const u of urlsRef.current) URL.revokeObjectURL(u); };
  }, []);

  const mutate = (fn: (draft: any) => void) => {
    setProfile((prev: any) => {
      if (!prev) return prev;
      const next = clone(prev);
      fn(next);
      return next;
    });
    setMsg("");
  };

  const checklist = useMemo(() => localChecklist(profile), [profile]);
  const progress = Math.round((checklist.filter((c) => c.complete).length / checklist.length) * 100);
  const current = STEPS[step];
  const preview = useMemo(() => (profile ? previewSchool(profile) : null), [profile]);
  const resolvePreviewMedia = (asset: any) => (asset ? assetUrls[asset.id] || asset.url || "" : "");

  const save = async (): Promise<boolean> => {
    if (!profile) return false;
    setSaving(true); setError(""); setMsg("");
    try {
      const res = await api("/institution/profile", {
        method: "PUT",
        body: JSON.stringify({
          expectedUpdatedAt: profile.updatedAt,
          general: profile.general,
          branding: profile.branding,
          about: profile.about,
          academics: profile.academics,
          admissions: profile.admissions,
          social: profile.social,
          page: profile.page,
        }),
      });
      setProfile({ ...res.profile, media: res.profile.media, gallery: res.profile.gallery });
      setMsg("Draft saved.");
      return true;
    } catch (e: any) {
      setError(e.code === "conflict" ? "Another session changed this profile. Reload the page, then save again." : e.message || "Could not save.");
      return false;
    } finally { setSaving(false); }
  };

  const saveAndNext = async () => {
    const ok = await save();
    if (ok && step < STEPS.length - 1) { setStep(step + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }
  };

  const afterUpload = async (kind: string, file: File, asset: any) => {
    const url = URL.createObjectURL(file);
    urlsRef.current.push(url);
    setAssetUrls((prev) => ({ ...prev, [asset.id]: url }));
    if (kind === "prospectus") {
      mutate((d) => { d.admissions.prospectus = asset; });
    } else if (["logo", "alt_logo", "emblem", "favicon", "cover", "background"].includes(kind)) {
      const key = kind === "alt_logo" ? "altLogo" : kind;
      mutate((d) => { d.branding[key] = asset; });
    }
    await loadProfile().catch(() => {});
  };

  const removeMedia = async (asset: any) => {
    if (!asset) return;
    setBusy(true); setError("");
    try {
      await api(`/institution/media/${asset.id}`, { method: "DELETE" });
      await loadProfile();
      setMsg("File removed.");
    } catch (e: any) { setError(e.message || "Could not remove the file."); }
    finally { setBusy(false); }
  };

  const uploadGallery = async (files: FileList | File[] | null) => {
    const list = files ? Array.from(files) : [];
    if (!list.length) return;
    setGalleryError("");
    const category = (customCategory.trim() || galleryCategory || "Other facilities").slice(0, 80);
    setGalleryUploading(true);
    try {
      for (const file of list) {
        if (!["image/jpeg", "image/png", "image/webp", "image/svg+xml"].includes(file.type)) { setGalleryError(`${file.name}: use JPEG, PNG, WebP or SVG.`); continue; }
        if (file.size > 5 * 1024 * 1024) { setGalleryError(`${file.name}: file is larger than 5MB.`); continue; }
        const dims = await imageSize(file);
        if (dims && (dims.width > 12000 || dims.height > 12000 || dims.width * dims.height > 64000000)) { setGalleryError(`${file.name}: image dimensions are too large.`); continue; }
        const form = new FormData();
        form.append("file", file);
        form.append("kind", "gallery");
        form.append("category", category);
        if (galleryCaption.trim()) form.append("caption", galleryCaption.trim());
        if (dims) { form.append("width", String(dims.width)); form.append("height", String(dims.height)); }
        const res = await apiForm("/institution/media", form);
        const url = URL.createObjectURL(file);
        urlsRef.current.push(url);
        setAssetUrls((prev) => ({ ...prev, [res.asset.id]: url }));
      }
      setGalleryCaption("");
      await loadProfile();
      setMsg("Gallery updated.");
    } catch (e: any) { setGalleryError(e.message || "Gallery upload failed."); }
    finally { setGalleryUploading(false); }
  };

  const patchGallery = async (item: any) => {
    setBusy(true); setError("");
    try {
      await api(`/institution/media/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ category: item.category, caption: item.caption, description: item.description, altText: item.altText, isCover: item.isCover }),
      });
      await loadProfile();
      setMsg("Gallery photo saved.");
    } catch (e: any) { setError(e.message || "Could not save the gallery photo."); }
    finally { setBusy(false); }
  };

  const reorderGallery = async (index: number, dir: -1 | 1) => {
    const next = [...(profile.gallery || [])];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    mutate((d) => { d.gallery = next; });
    setBusy(true);
    try {
      await api("/institution/media/reorder", { method: "POST", body: JSON.stringify({ ids: next.map((g: any) => g.id) }) });
      await loadProfile();
    } catch (e: any) { setError(e.message || "Could not reorder the gallery."); }
    finally { setBusy(false); }
  };

  const publish = async (makeLive: boolean) => {
    setBusy(true); setError(""); setMsg("");
    try {
      if (makeLive) {
        const ok = await save();
        if (!ok) return;
      }
      const res = await api(makeLive ? "/institution/publish" : "/institution/unpublish", { method: "POST", body: "{}" });
      await loadProfile();
      setMsg(!makeLive ? "The public page is now hidden." : res.status === "published" ? "Published. The public landing page is now live." : "Sent for approval. Your page stays hidden until BigSchools approves it. Everything else in your workspace works now.");
      return res;
    } catch (e: any) { setError(e.message || "Could not change the publish state."); }
    finally { setBusy(false); }
  };

  const saveSlug = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      const res = await api("/institution/slug", { method: "POST", body: JSON.stringify({ slug: slugInput }) });
      setTenant(res.slug);
      setSlugInput(res.slug);
      await loadProfile();
      setMsg("Public page address updated.");
    } catch (e: any) { setError(e.message || "Could not change the page address."); }
    finally { setBusy(false); }
  };

  const toggleList = (group: string, field: string, value: string) => {
    mutate((d) => {
      const arr: string[] = Array.isArray(d[group][field]) ? d[group][field] : [];
      d[group][field] = arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value];
    });
  };

  const moveSection = (key: string, dir: -1 | 1) => {
    mutate((d) => {
      const arr: string[] = [...(d.page.sections || [])];
      const i = arr.indexOf(key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      d.page.sections = arr;
    });
  };

  if (loading) return <div className="p-8 text-center text-text-muted">Loading institution profile…</div>;
  if (!profile) return <div className="p-8 text-center text-red-600">{error || "Could not load the institution profile."}</div>;

  const g = profile.general;
  const b = profile.branding;
  const a = profile.about;
  const ac = profile.academics;
  const ad = profile.admissions;
  const s = profile.social;
  const p = profile.page;
  const countryInfo = COUNTRIES.find((c) => c.code === g.country);

  const setGeneral = (k: string, v: any) => mutate((d) => { d.general[k] = v; });
  const setBrand = (k: string, v: any) => mutate((d) => { d.branding[k] = v; });
  const setAbout = (k: string, v: any) => mutate((d) => { d.about[k] = v; });
  const setAcad = (k: string, v: any) => mutate((d) => { d.academics[k] = v; });
  const setAdm = (k: string, v: any) => mutate((d) => { d.admissions[k] = v; });
  const setSoc = (k: string, v: any) => mutate((d) => { d.social[k] = v; });

  const chooseCountry = (value: string) => mutate((d) => {
    d.general.country = value;
    const info = COUNTRIES.find((c) => c.code === value);
    if (info && !info.regions.includes(d.general.region)) d.general.region = "";
    if (info && !info.districts.includes(d.general.district)) d.general.district = "";
  });

  const mediaPreview = (asset: any) => (asset ? assetUrls[asset.id] || asset.url || "" : "");
  const singleKinds: { kind: string; key: string; label: string; help: string }[] = [
    { kind: "logo", key: "logo", label: "Primary logo", help: "Full colour logo used in the header and tenant workspace." },
    { kind: "alt_logo", key: "altLogo", label: "Alternative or monochrome logo", help: "Used on dark headers or single-colour printing." },
    { kind: "emblem", key: "emblem", label: "Emblem or crest", help: "Optional badge or crest." },
    { kind: "favicon", key: "favicon", label: "Favicon", help: "Small square icon. Suggested 64×64px." },
    { kind: "cover", key: "cover", label: "Campus cover photograph", help: "Wide photo for the landing page hero. Suggested 1600×900px." },
    { kind: "background", key: "background", label: "Optional background image", help: "Subtle background texture or campus image." },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-brand">Institution Profile and Public Page</h1>
          <p className="mt-1 max-w-2xl text-sm text-text-muted">Build your institution's identity and public landing page. Every section is optional except the general information needed to publish. Your progress saves as a draft.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={p.status === "published" ? "success" : p.status === "unpublished" ? "warning" : "brand"}>{p.status === "in_review" ? "waiting for approval" : String(p.status || "draft")}</Badge>
          <Link to={p.status === "published" ? `/schools/${profile.slug}` : "#"} target="_blank" className={`text-sm font-semibold text-brand ${p.status === "published" ? "hover:underline" : "pointer-events-none opacity-40"}`}>View public page</Link>
        </div>
      </div>

      {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}
      {msg ? <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{msg}</div> : null}

      {p.reviewReason ? <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">BigSchools did not approve the public page: {p.reviewReason} Change it and publish again to send it back.</div> : null}
      <p className="text-sm text-text-muted">Link for parents, also while your page is hidden: <Link to={`/schools/${profile.slug}/request-access`} target="_blank" className="break-all font-medium text-brand hover:underline">{window.location.origin}/schools/{profile.slug}/request-access</Link></p>

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-text">{progress}% profile complete</p>
          <p className="text-xs text-text-muted">Save and resume any time. Nothing is public until you publish and BigSchools approves the page.</p>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-8">
          {STEPS.map((sItem, i) => {
            const done = checklist.find((c) => c.key === sItem.key)?.complete;
            return (
              <button key={sItem.key} type="button" onClick={() => setStep(i)}
                className={`rounded-lg border px-2 py-2 text-left text-xs font-medium transition ${i === step ? "border-brand bg-brand-soft text-brand" : "border-border text-text-muted hover:border-brand"}`}>
                <span className="flex items-center gap-1.5">
                  <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${done ? "bg-green-600 text-white" : i === step ? "bg-brand text-white" : "bg-muted text-text-muted"}`}>{done ? "✓" : i + 1}</span>
                  <span className="leading-tight">{sItem.title}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-4">
              <p className="text-xs font-bold uppercase tracking-wider text-text-muted">Step {step + 1} of {STEPS.length}</p>
              <h2 className="mt-1 text-xl font-bold text-text">{current.title}</h2>
              <p className="mt-1 text-sm text-text-muted">{current.help}</p>
            </div>

            {current.key === "general" && (
              <div className="grid gap-4 md:grid-cols-2">
                <div><label className={labelCls}>Official institution name *</label><Input value={g.name} onChange={(e) => setGeneral("name", e.target.value)} required /></div>
                <div><label className={labelCls}>Common or abbreviated name</label><Input value={g.shortName} onChange={(e) => setGeneral("shortName", e.target.value)} placeholder="e.g. St. Mary's" /></div>
                <div><label className={labelCls}>Institution registration number</label><Input value={g.registrationNumber} onChange={(e) => setGeneral("registrationNumber", e.target.value)} placeholder="Where applicable" /></div>
                <div><label className={labelCls}>Institution category</label>
                  <select className={inputCls} value={g.institutionCategory} onChange={(e) => setGeneral("institutionCategory", e.target.value)}>
                    <option value="school">School</option><option value="college">College</option><option value="university">University</option>
                    <option value="technical_institute">Technical institute</option><option value="vocational_institute">Vocational institute</option>
                    <option value="teacher_training_institute">Teacher training institute</option><option value="nursing_institute">Nursing institute</option><option value="other">Other</option>
                  </select>
                </div>
                <div><label className={labelCls}>Institution type</label>
                  <select className={inputCls} value={g.institutionType} onChange={(e) => setGeneral("institutionType", e.target.value)}>
                    <option value="nursery">Nursery / Pre-primary</option><option value="primary">Primary school</option>
                    <option value="secondary">Secondary school</option><option value="college">College</option><option value="university">University</option>
                    <option value="technical">Technical institution</option><option value="vocational">Vocational institution</option>
                    <option value="teacher_training">Teacher training institution</option><option value="nursing">Nursing / Allied health</option>
                    <option value="tertiary">Tertiary institution</option><option value="other">Other education provider</option>
                  </select>
                </div>
                <div><label className={labelCls}>Country *</label>
                  <select className={inputCls} value={g.country} onChange={(e) => chooseCountry(e.target.value)}>
                    <option value="">Select country…</option>
                    {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                    {g.country && !COUNTRIES.some((c) => c.code === g.country) ? <option value={g.country}>{g.country}</option> : null}
                  </select>
                </div>
                <div><label className={labelCls}>Region / state / province</label>
                  {countryInfo?.regions.length ? (
                    <select className={inputCls} value={g.region} onChange={(e) => setGeneral("region", e.target.value)}>
                      <option value="">Select region…</option>
                      {countryInfo.regions.map((r) => <option key={r} value={r}>{r}</option>)}
                      {g.region && !countryInfo.regions.includes(g.region) ? <option value={g.region}>{g.region}</option> : null}
                    </select>
                  ) : <Input value={g.region} onChange={(e) => setGeneral("region", e.target.value)} />}
                </div>
                <div><label className={labelCls}>District / county</label>
                  {countryInfo?.districts.length ? (
                    <select className={inputCls} value={g.district} onChange={(e) => setGeneral("district", e.target.value)}>
                      <option value="">Select district…</option>
                      {countryInfo.districts.map((r) => <option key={r} value={r}>{r}</option>)}
                      {g.district && !countryInfo.districts.includes(g.district) ? <option value={g.district}>{g.district}</option> : null}
                    </select>
                  ) : <Input value={g.district} onChange={(e) => setGeneral("district", e.target.value)} />}
                </div>
                <div><label className={labelCls}>Municipality / town</label><Input value={g.municipality} onChange={(e) => setGeneral("municipality", e.target.value)} /></div>
                <div><label className={labelCls}>Physical address</label><Input value={g.physicalAddress} onChange={(e) => setGeneral("physicalAddress", e.target.value)} placeholder="Plot, street, village" /></div>
                <div><label className={labelCls}>Postal address</label><Input value={g.postalAddress} onChange={(e) => setGeneral("postalAddress", e.target.value)} placeholder="P.O. Box…" /></div>
                <div><label className={labelCls}>Official telephone</label><Input value={g.officialPhone} onChange={(e) => setGeneral("officialPhone", e.target.value)} /></div>
                <div><label className={labelCls}>Alternative telephone</label><Input value={g.altPhone} onChange={(e) => setGeneral("altPhone", e.target.value)} /></div>
                <div><label className={labelCls}>Official email</label><Input type="email" value={g.officialEmail} onChange={(e) => setGeneral("officialEmail", e.target.value)} /></div>
                <div><label className={labelCls}>Website</label><Input value={g.website} onChange={(e) => setGeneral("website", e.target.value)} placeholder="https://…" /></div>
                <div><label className={labelCls}>Year established</label><Input type="number" value={g.yearEstablished ?? ""} onChange={(e) => setGeneral("yearEstablished", e.target.value)} placeholder="e.g. 1998" /></div>
                <div><label className={labelCls}>Ownership category</label>
                  <select className={inputCls} value={g.ownershipCategory} onChange={(e) => setGeneral("ownershipCategory", e.target.value)}>
                    <option value="">Select ownership…</option><option value="private">Private</option><option value="government">Government</option>
                    <option value="government_aided">Government-aided</option><option value="faith_based">Faith-based</option><option value="community">Community</option>
                    <option value="company">Company</option><option value="trust">Trust</option><option value="other">Other</option>
                  </select>
                </div>
                <div><label className={labelCls}>Operating status</label>
                  <select className={inputCls} value={g.operatingStatus} onChange={(e) => setGeneral("operatingStatus", e.target.value)}>
                    <option value="operating">Operating</option><option value="temporarily_closed">Temporarily closed</option><option value="planned">Planned</option><option value="closed">Closed</option>
                  </select>
                </div>
              </div>
            )}

            {current.key === "branding" && (
              <div className="space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="md:col-span-2"><label className={labelCls}>Tagline or motto</label><Input value={b.tagline} onChange={(e) => setBrand("tagline", e.target.value)} maxLength={160} placeholder="e.g. Knowledge, integrity and service" /><p className="mt-1 text-xs text-text-muted">A short line shown in the header and hero.</p></div>
                  <div><label className={labelCls}>Institutional motto</label><Input value={b.motto} onChange={(e) => setBrand("motto", e.target.value)} maxLength={200} /></div>
                  <div><label className={labelCls}>Approved typography</label>
                    <select className={inputCls} value={b.fontPreference} onChange={(e) => setBrand("fontPreference", e.target.value)}>
                      {(fonts.length ? fonts : ["manrope", "inter", "georgia", "merriweather", "system"]).map((f) => <option key={f} value={f}>{f === "manrope" ? "Manrope (default)" : f === "inter" ? "Inter" : f === "georgia" ? "Georgia" : f === "merriweather" ? "Merriweather" : "System sans-serif"}</option>)}
                    </select>
                  </div>
                  <div><label className={labelCls}>Primary brand colour</label>
                    <div className="flex gap-2"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(b.primaryColor) ? b.primaryColor : "#092C70"} onChange={(e) => setBrand("primaryColor", e.target.value.toUpperCase())} className="h-10 w-12 cursor-pointer rounded border border-border" /><Input value={b.primaryColor} onChange={(e) => setBrand("primaryColor", e.target.value)} /></div>
                    <div className="mt-2 flex flex-wrap gap-1">{COLORS.map((c) => <button key={c} type="button" onClick={() => setBrand("primaryColor", c)} className="h-6 w-6 rounded-full border border-black/10" style={{ background: c }} aria-label={`Use ${c}`} />)}</div>
                  </div>
                  <div><label className={labelCls}>Secondary brand colour</label>
                    <div className="flex gap-2"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(b.secondaryColor) ? b.secondaryColor : "#0753C8"} onChange={(e) => setBrand("secondaryColor", e.target.value.toUpperCase())} className="h-10 w-12 cursor-pointer rounded border border-border" /><Input value={b.secondaryColor} onChange={(e) => setBrand("secondaryColor", e.target.value)} /></div>
                  </div>
                  <div><label className={labelCls}>Accent colour</label>
                    <div className="flex gap-2"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(b.accentColor) ? b.accentColor : "#F9B900"} onChange={(e) => setBrand("accentColor", e.target.value.toUpperCase())} className="h-10 w-12 cursor-pointer rounded border border-border" /><Input value={b.accentColor} onChange={(e) => setBrand("accentColor", e.target.value)} /></div>
                  </div>
                  <div><label className={labelCls}>Logo presentation</label>
                    <select className={inputCls} value={b.logoPresentation} onChange={(e) => setBrand("logoPresentation", e.target.value)}><option value="left">Left aligned</option><option value="center">Centered</option></select>
                  </div>
                  <div><label className={labelCls}>Header appearance</label>
                    <select className={inputCls} value={b.headerStyle} onChange={(e) => setBrand("headerStyle", e.target.value)}><option value="light">Light</option><option value="dark">Dark</option><option value="brand">Brand colour</option></select>
                  </div>
                </div>
                {hexContrastWarning(b.primaryColor) ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Primary colour is too light for white button text. Choose a darker colour before saving.</p> : null}
                <div className="grid gap-3 md:grid-cols-2">
                  {singleKinds.map((item) => (
                    <MediaSlot key={item.kind} kind={item.kind} label={item.label} help={item.help}
                      asset={(b as any)[item.key]} previewUrl={mediaPreview((b as any)[item.key])}
                      uploading={uploading} setUploading={setUploading}
                      onUploaded={(asset, file) => afterUpload(item.kind, file, asset)}
                      onDelete={removeMedia} />
                  ))}
                </div>
              </div>
            )}

            {current.key === "about" && (
              <div className="space-y-4">
                <div><label className={labelCls}>Short institutional introduction</label><textarea className={areaCls} maxLength={600} value={a.shortIntro} onChange={(e) => setAbout("shortIntro", e.target.value)} placeholder="One or two sentences shown near the top of your page." /><p className="mt-1 text-xs text-text-muted">{a.shortIntro.length}/600 characters. Example: “A community school in Wakiso offering holistic, learner-centred education since 1998.”</p></div>
                <RichField label="Full institutional description" help="Suggested 150–400 words. Describe your learners, programmes and what makes your institution distinctive." value={a.fullDescription} onChange={(v) => setAbout("fullDescription", v)} />
                <div className="grid gap-4 md:grid-cols-2">
                  <RichField label="History and background" value={a.history} onChange={(v) => setAbout("history", v)} placeholder="How the institution has grown over time." />
                  <RichField label="Founding story" value={a.foundingStory} onChange={(v) => setAbout("foundingStory", v)} placeholder="Who founded it and why?" />
                  <RichField label="Mission statement" value={a.mission} onChange={(v) => setAbout("mission", v)} help="Example: “To nurture confident, skilled and responsible citizens.”" />
                  <RichField label="Vision statement" value={a.vision} onChange={(v) => setAbout("vision", v)} />
                  <RichField label="Core values" value={a.coreValues} onChange={(v) => setAbout("coreValues", v)} help="Use a list for values such as integrity, excellence and respect." />
                  <RichField label="Educational philosophy" value={a.educationalPhilosophy} onChange={(v) => setAbout("educationalPhilosophy", v)} />
                  <RichField label="Leadership introduction" value={a.leadershipIntro} onChange={(v) => setAbout("leadershipIntro", v)} />
                  <RichField label="Principal's or headteacher's welcome message" value={a.welcomeMessage} onChange={(v) => setAbout("welcomeMessage", v)} />
                </div>
              </div>
            )}

            {current.key === "gallery" && (
              <div className="space-y-5">
                <RichField label="Campus and facilities introduction" help="Optional. Describe classrooms, laboratories, libraries, sports grounds, boarding and other facilities." value={a.facilities} onChange={(v) => setAbout("facilities", v)} />
                <div className="rounded-xl border border-border bg-white p-4">
                  <p className="text-sm font-semibold text-text">Add gallery photographs</p>
                  <p className="mt-1 text-xs text-text-muted">Only upload photos of campus, facilities and approved activities. Never upload private learner photographs or confidential documents.</p>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <div><label className={labelCls}>Category</label>
                      <select className={inputCls} value={galleryCategory} onChange={(e) => setGalleryCategory(e.target.value)}>
                        {GALLERY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div><label className={labelCls}>Or custom category</label><Input value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="e.g. Music room" /></div>
                    <div className="md:col-span-2"><label className={labelCls}>Caption (optional)</label><Input value={galleryCaption} onChange={(e) => setGalleryCaption(e.target.value)} placeholder="e.g. Main administration block" /></div>
                  </div>
                  <div className="mt-3">
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => { e.preventDefault(); uploadGallery(e.dataTransfer.files); }}
                      className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-muted/60 px-3 py-5 text-center"
                    >
                      <p className="text-xs text-text-muted">Drag and drop several images here, or</p>
                      <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/svg+xml" className="hidden" id="gallery-multi" onChange={(e) => uploadGallery(e.target.files)} />
                      <button type="button" disabled={galleryUploading} onClick={() => document.getElementById("gallery-multi")?.click()} className="mt-1 text-xs font-semibold text-brand hover:underline disabled:opacity-50">{galleryUploading ? "Uploading…" : "choose gallery images"}</button>
                      <p className="mt-1 text-[11px] text-text-muted">JPEG, PNG, WebP or SVG, up to 5MB each. Caption applies to images selected in one upload.</p>
                    </div>
                    {galleryError ? <p className="mt-2 text-xs text-red-600">{galleryError}</p> : null}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between"><p className="text-sm font-semibold text-text">Gallery photos ({profile.gallery?.length || 0})</p><p className="text-xs text-text-muted">Use arrows to reorder. Choose one cover image.</p></div>
                  {(!profile.gallery || profile.gallery.length === 0) ? <p className="mt-2 rounded-lg border border-dashed border-border p-4 text-sm text-text-muted">No gallery photos yet. You can skip this step and add photos later.</p> : (
                    <div className="mt-3 space-y-3">
                      {profile.gallery.map((item: any, idx: number) => (
                        <div key={item.id} className="grid gap-3 rounded-xl border border-border bg-white p-3 md:grid-cols-[140px_minmax(0,1fr)]">
                          <div>
                            <img src={mediaPreview(item)} alt={item.altText || item.caption || "Gallery photo"} className="h-28 w-full rounded-lg object-cover bg-muted" />
                            <div className="mt-2 flex items-center justify-between gap-1">
                              <div className="flex gap-1">
                                <button type="button" disabled={idx === 0 || busy} onClick={() => reorderGallery(idx, -1)} className="rounded border border-border px-2 py-1 text-xs text-text disabled:opacity-40" aria-label="Move up">↑</button>
                                <button type="button" disabled={idx === profile.gallery.length - 1 || busy} onClick={() => reorderGallery(idx, 1)} className="rounded border border-border px-2 py-1 text-xs text-text disabled:opacity-40" aria-label="Move down">↓</button>
                              </div>
                              <button type="button" disabled={busy} onClick={() => removeMedia(item)} className="text-xs text-red-600 hover:underline">Delete</button>
                            </div>
                          </div>
                          <div className="grid gap-2 md:grid-cols-2">
                            <div><label className="mb-1 block text-xs font-medium text-text-muted">Category</label>
                              <select className={inputCls} value={item.category || "Other facilities"} onChange={(e) => mutate((d) => { const it = d.gallery.find((x: any) => x.id === item.id); if (it) it.category = e.target.value; })}>
                                {GALLERY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                {item.category && !GALLERY_CATEGORIES.includes(item.category) ? <option value={item.category}>{item.category}</option> : null}
                              </select>
                            </div>
                            <div><label className="mb-1 block text-xs font-medium text-text-muted">Caption</label><Input value={item.caption || ""} onChange={(e) => mutate((d) => { const it = d.gallery.find((x: any) => x.id === item.id); if (it) it.caption = e.target.value; })} /></div>
                            <div><label className="mb-1 block text-xs font-medium text-text-muted">Alt text (for accessibility)</label><Input value={item.altText || ""} onChange={(e) => mutate((d) => { const it = d.gallery.find((x: any) => x.id === item.id); if (it) it.altText = e.target.value; })} placeholder="Describe the image" /></div>
                            <div><label className="mb-1 block text-xs font-medium text-text-muted">Description (optional)</label><Input value={item.description || ""} onChange={(e) => mutate((d) => { const it = d.gallery.find((x: any) => x.id === item.id); if (it) it.description = e.target.value; })} /></div>
                            <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-2">
                              <label className="flex items-center gap-2 text-xs font-medium text-text"><input type="checkbox" checked={!!item.isCover} onChange={(e) => mutate((d) => { for (const it of d.gallery) it.isCover = it.id === item.id ? e.target.checked : false; })} /> Use as cover photo</label>
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => patchGallery(item)}>Save photo details</Button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {current.key === "academics" && (
              <div className="space-y-4">
                <p className="rounded-lg border border-border bg-muted px-3 py-2 text-xs text-text-muted">Suggestions come from your workspace: classes, subjects, departments, curriculum mappings and courses. Select only the offerings you want shown publicly.</p>
                <label className="flex items-center gap-2 text-sm font-medium text-text"><input type="checkbox" checked={ac.showOfferings !== false} onChange={(e) => setAcad("showOfferings", e.target.checked)} /> Show academic programmes and offerings on the public page</label>
                {sources.classLevels?.length ? (
                  <div><label className={labelCls}>Education levels</label><div className="flex flex-wrap gap-2">{sources.classLevels.map((v: string) => <button key={v} type="button" onClick={() => toggleList("academics", "educationLevels", v)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${ac.educationLevels.includes(v) ? "border-brand bg-brand text-white" : "border-border bg-white text-text hover:border-brand"}`}>{v}</button>)}</div></div>
                ) : null}
                <div className="grid gap-4 md:grid-cols-2">
                  <div><label className={labelCls}>Curriculum framework</label><Input list="curricula-list" value={ac.curriculum} onChange={(e) => setAcad("curriculum", e.target.value)} placeholder="e.g. National curriculum" /><datalist id="curricula-list">{sources.curricula?.map((c: string) => <option key={c} value={c} />)}</datalist></div>
                  <div><label className={labelCls}>Examination framework</label><Input value={ac.examinations} onChange={(e) => setAcad("examinations", e.target.value)} placeholder="e.g. UNEB, UACE" /></div>
                  <div><label className={labelCls}>Education levels (one per line)</label><textarea className={areaCls} value={(ac.educationLevels || []).join("\n")} onChange={(e) => setAcad("educationLevels", lines(e.target.value))} /></div>
                  <div><label className={labelCls}>Faculties / schools (one per line)</label><textarea className={areaCls} value={(ac.faculties || []).join("\n")} onChange={(e) => setAcad("faculties", lines(e.target.value))} /></div>
                  <div><label className={labelCls}>Departments {sources.departments?.length ? "(from workspace)" : "(one per line)"}</label><textarea className={areaCls} value={(ac.departments || []).join("\n")} onChange={(e) => setAcad("departments", lines(e.target.value))} />{sources.departments?.length ? <div className="mt-2 flex flex-wrap gap-1.5">{sources.departments.map((v: string) => <button key={v} type="button" onClick={() => toggleList("academics", "departments", v)} className={`rounded-full border px-2.5 py-1 text-xs ${ac.departments.includes(v) ? "border-brand bg-brand-soft text-brand" : "border-border text-text-muted"}`}>{v}</button>)}</div> : null}</div>
                  <div><label className={labelCls}>Programmes / courses (one per line)</label><textarea className={areaCls} value={(ac.programmes || []).join("\n")} onChange={(e) => setAcad("programmes", lines(e.target.value))} />{sources.courses?.length ? <div className="mt-2 flex flex-wrap gap-1.5">{sources.courses.map((c: any) => <button key={c.title} type="button" onClick={() => toggleList("academics", "programmes", c.title)} className={`rounded-full border px-2.5 py-1 text-xs ${ac.programmes.includes(c.title) ? "border-brand bg-brand-soft text-brand" : "border-border text-text-muted"}`}>{c.title}</button>)}</div> : null}</div>
                  <div><label className={labelCls}>Subjects (one per line)</label><textarea className={areaCls} value={(ac.subjects || []).join("\n")} onChange={(e) => setAcad("subjects", lines(e.target.value))} />{sources.subjects?.length ? <div className="mt-2 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">{sources.subjects.slice(0, 40).map((v: string) => <button key={v} type="button" onClick={() => toggleList("academics", "subjects", v)} className={`rounded-full border px-2.5 py-1 text-xs ${ac.subjects.includes(v) ? "border-brand bg-brand-soft text-brand" : "border-border text-text-muted"}`}>{v}</button>)}</div> : null}</div>
                  <div><label className={labelCls}>Qualifications (one per line)</label><textarea className={areaCls} value={(ac.qualifications || []).join("\n")} onChange={(e) => setAcad("qualifications", lines(e.target.value))} /></div>
                  <div><label className={labelCls}>Study modes (one per line)</label><textarea className={areaCls} value={(ac.studyModes || []).join("\n")} onChange={(e) => setAcad("studyModes", lines(e.target.value))} placeholder="Full-time&#10;Part-time&#10;Distance learning" /></div>
                  <div><label className={labelCls}>Trades and specialisations (one per line)</label><textarea className={areaCls} value={(ac.trades || []).join("\n")} onChange={(e) => setAcad("trades", lines(e.target.value))} /></div>
                  <div><label className={labelCls}>Clinical training specialisations (one per line)</label><textarea className={areaCls} value={(ac.clinicalSpecializations || []).join("\n")} onChange={(e) => setAcad("clinicalSpecializations", lines(e.target.value))} /></div>
                </div>
              </div>
            )}

            {current.key === "admissions" && (
              <div className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div><label className={labelCls}>Admission contact name</label><Input value={ad.contactName} onChange={(e) => setAdm("contactName", e.target.value)} /></div>
                  <div><label className={labelCls}>Admission telephone</label><Input value={ad.contactPhone} onChange={(e) => setAdm("contactPhone", e.target.value)} /></div>
                  <div><label className={labelCls}>Admission email</label><Input type="email" value={ad.contactEmail} onChange={(e) => setAdm("contactEmail", e.target.value)} /></div>
                  <div><label className={labelCls}>Enquiry telephone</label><Input value={ad.enquiryPhone} onChange={(e) => setAdm("enquiryPhone", e.target.value)} /></div>
                  <div><label className={labelCls}>Enquiry email</label><Input type="email" value={ad.enquiryEmail} onChange={(e) => setAdm("enquiryEmail", e.target.value)} /></div>
                  <div><label className={labelCls}>Application URL (external, if any)</label><Input value={ad.applicationUrl} onChange={(e) => setAdm("applicationUrl", e.target.value)} placeholder="https://…" /></div>
                  <div><label className={labelCls}>Admissions opening date</label><Input type="date" value={ad.openingDate} onChange={(e) => setAdm("openingDate", e.target.value)} /></div>
                  <div><label className={labelCls}>Admissions closing date</label><Input type="date" value={ad.closingDate} onChange={(e) => setAdm("closingDate", e.target.value)} /></div>
                  <div><label className={labelCls}>Entry levels</label><Input value={ad.entryLevels} onChange={(e) => setAdm("entryLevels", e.target.value)} placeholder="e.g. Senior 1, Senior 5, Certificate" /></div>
                  <div><label className={labelCls}>Public call-to-action</label>
                    <select className={inputCls} value={ad.ctaType} onChange={(e) => setAdm("ctaType", e.target.value)}>
                      <option value="apply">Apply for admission</option><option value="request_info">Request information</option>
                      <option value="contact_admissions">Contact admissions</option><option value="visit">Visit our institution</option><option value="none">No button</option>
                    </select>
                  </div>
                  <div><label className={labelCls}>Button label (optional)</label><Input value={ad.ctaLabel} onChange={(e) => setAdm("ctaLabel", e.target.value)} placeholder="Use default label" /></div>
                  <div><label className={labelCls}>Visit or external CTA link</label><Input value={ad.ctaUrl} onChange={(e) => setAdm("ctaUrl", e.target.value)} placeholder="https://… or leave blank" /></div>
                </div>
                <label className="flex items-center gap-2 text-sm font-medium text-text"><input type="checkbox" checked={!!ad.admissionsOpen} onChange={(e) => setAdm("admissionsOpen", e.target.checked)} /> Accept online admission applications on my public page</label>
                <p className="text-xs text-text-muted">“Apply for admission” links to your online application form only when online admissions are open. If they are closed and no application URL is set, the button is not shown.</p>
                <RichField label="Admissions introduction" value={ad.intro} onChange={(v) => setAdm("intro", v)} placeholder="Welcome prospective learners and families." />
                <RichField label="Admission requirements" value={ad.requirements} onChange={(v) => setAdm("requirements", v)} placeholder="Documents, fees, interviews or entrance tests." />
                <RichField label="Application instructions" value={ad.instructions} onChange={(v) => setAdm("instructions", v)} placeholder="Step-by-step application guidance." />
                <MediaSlot kind="prospectus" label="Prospectus or admission guide" help="Optional downloadable PDF, up to 8MB." accept="application/pdf"
                  asset={ad.prospectus} previewUrl={mediaPreview(ad.prospectus)} uploading={uploading} setUploading={setUploading}
                  onUploaded={(asset, file) => afterUpload("prospectus", file, asset)} onDelete={removeMedia} />
              </div>
            )}

            {current.key === "social" && (
              <div className="space-y-4">
                <p className="text-xs text-text-muted">Only add official channels. Links must start with https:// and are shown only when configured.</p>
                <div className="grid gap-4 md:grid-cols-2">
                  {[
                    ["facebook", "Facebook", "https://facebook.com/…"], ["instagram", "Instagram", "https://instagram.com/…"],
                    ["linkedin", "LinkedIn", "https://linkedin.com/…"], ["youtube", "YouTube", "https://youtube.com/…"],
                    ["tiktok", "TikTok", "https://tiktok.com/@…"], ["x", "X", "https://x.com/…"],
                    ["whatsapp", "WhatsApp", "https://wa.me/…"],
                  ].map(([key, label, placeholder]) => (
                    <div key={key}><label className={labelCls}>{label}</label><Input value={s[key] || ""} onChange={(e) => setSoc(key, e.target.value)} placeholder={placeholder} /></div>
                  ))}
                </div>
                <div>
                  <div className="flex items-center justify-between"><label className={labelCls}>Other official website links</label><button type="button" onClick={() => mutate((d) => { d.social.otherLinks = [...(d.social.otherLinks || []), { label: "", url: "" }]; })} className="text-xs font-semibold text-brand hover:underline">+ Add link</button></div>
                  {(s.otherLinks || []).length === 0 ? <p className="text-xs text-text-muted">No extra links.</p> : (
                    <div className="space-y-2">{(s.otherLinks || []).map((item: any, i: number) => (
                      <div key={i} className="flex gap-2">
                        <Input placeholder="Link label" value={item.label} onChange={(e) => mutate((d) => { d.social.otherLinks[i].label = e.target.value; })} />
                        <Input placeholder="https://…" value={item.url} onChange={(e) => mutate((d) => { d.social.otherLinks[i].url = e.target.value; })} />
                        <button type="button" onClick={() => mutate((d) => { d.social.otherLinks.splice(i, 1); })} className="shrink-0 text-xs text-red-600 hover:underline">Remove</button>
                      </div>
                    ))}</div>
                  )}
                </div>
              </div>
            )}

            {current.key === "publish" && preview && (
              <div className="space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-border bg-white p-4">
                    <p className="text-sm font-semibold text-text">Public page address</p>
                    <p className="mt-1 text-xs text-text-muted">www.bigschools.space/schools/{profile.slug}</p>
                    <div className="mt-3 flex gap-2"><Input value={slugInput} onChange={(e) => setSlugInput(e.target.value)} placeholder="institution-name" /><Button variant="secondary" disabled={busy || slugInput === profile.slug} onClick={saveSlug}>Update address</Button></div>
                    <p className="mt-2 text-xs text-text-muted">Changing the address changes the public URL. Share the new link after the change.</p>
                  </div>
                  <div className="rounded-xl border border-border bg-white p-4">
                    <p className="text-sm font-semibold text-text">Publish status</p>
                    <p className="mt-1 text-sm text-text-muted">{p.status === "published" ? "Your public page is live and discoverable in the directory and sitemap." : p.status === "in_review" ? "Your page is waiting for approval. Visitors cannot see it yet." : "Your page is not public. Publish it to send it to BigSchools for approval."}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {p.status === "published" ? <Button variant="secondary" disabled={busy} onClick={() => publish(false)}>Unpublish</Button> : p.status === "in_review" ? <Button variant="secondary" disabled={busy} onClick={() => publish(false)}>Take back the request</Button> : <Button disabled={busy} onClick={() => publish(true)}>{busy ? "Publishing…" : "Publish public page"}</Button>}
                      {p.status === "published" ? <Link to={`/schools/${profile.slug}`} target="_blank" className="inline-flex items-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-brand hover:bg-brand-soft">Open public page</Link> : null}
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-white p-4">
                  <p className="text-sm font-semibold text-text">Sections and order</p>
                  <p className="mt-1 text-xs text-text-muted">Reorder or hide optional sections. Empty sections are never shown publicly.</p>
                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    {(p.sections || []).map((key: string, i: number) => (
                      <div key={key} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                        <label className="flex items-center gap-2 text-sm font-medium text-text">
                          <input type="checkbox" checked={!p.hiddenSections.includes(key)} onChange={(e) => mutate((d) => { if (e.target.checked) d.page.hiddenSections = d.page.hiddenSections.filter((x: string) => x !== key); else if (!d.page.hiddenSections.includes(key)) d.page.hiddenSections = [...d.page.hiddenSections, key]; })} />
                          {p.sectionLabels?.[key] || key}
                        </label>
                        <div className="flex gap-1">
                          <button type="button" disabled={i === 0} onClick={() => moveSection(key, -1)} className="rounded border border-border px-1.5 py-0.5 text-xs text-text disabled:opacity-30" aria-label="Move section up">↑</button>
                          <button type="button" disabled={i === p.sections.length - 1} onClick={() => moveSection(key, 1)} className="rounded border border-border px-1.5 py-0.5 text-xs text-text disabled:opacity-30" aria-label="Move section down">↓</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-text">Full preview</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setViewMode("desktop")} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${viewMode === "desktop" ? "bg-brand text-white" : "border border-border text-text"}`}>Desktop</button>
                    <button type="button" onClick={() => setViewMode("mobile")} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${viewMode === "mobile" ? "bg-brand text-white" : "border border-border text-text"}`}>Mobile</button>
                  </div>
                </div>
                <div className="overflow-hidden rounded-2xl border border-border bg-muted p-3">
                  <div className={`mx-auto overflow-hidden rounded-xl border border-border bg-white shadow-sm ${viewMode === "mobile" ? "max-w-[390px]" : "w-full"}`}>
                    <InstitutionSite school={preview} resolveMedia={resolvePreviewMedia} preview mode={viewMode} />
                  </div>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <Button variant="secondary" disabled={step === 0 || saving} onClick={() => setStep(Math.max(0, step - 1))}>Previous</Button>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" disabled={saving || busy} onClick={() => save()}>{saving ? "Saving…" : "Save draft"}</Button>
                <Button variant="ghost" disabled={saving || busy} onClick={async () => { const ok = await save(); if (ok) navigate("/dashboard"); }}>Save and exit</Button>
                {step < STEPS.length - 1 ? (
                  <>
                    <Button variant="secondary" disabled={saving} onClick={() => setStep(Math.min(STEPS.length - 1, step + 1))}>Skip</Button>
                    <Button disabled={saving} onClick={saveAndNext}>{saving ? "Saving…" : "Save and continue"}</Button>
                  </>
                ) : (
                  <Button variant="secondary" disabled={saving || busy} onClick={() => save()}>Save changes</Button>
                )}
              </div>
            </div>
          </Card>
        </div>

        <aside className="hidden xl:block">
          <div className="sticky top-4">
            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-text">Live preview</p>
                <span className="text-[11px] text-text-muted">Updates as you type</span>
              </div>
              <div className="mx-auto max-h-[70vh] w-full max-w-[340px] overflow-y-auto rounded-xl border border-border bg-white shadow-sm">
                {preview ? <InstitutionSite school={preview} resolveMedia={resolvePreviewMedia} preview /> : null}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-text-muted">This is a live draft preview. Only saved changes appear on the public page after you publish.</p>
            </Card>
          </div>
        </aside>
      </div>
    </div>
  );
}
