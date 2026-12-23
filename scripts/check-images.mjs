import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());
const PUBLIC = path.join(ROOT, "client/public");
const IMAGES_TS = path.join(ROOT, "client/src/components/home/images.ts");

const src = fs.readFileSync(IMAGES_TS, "utf8");
const slugRegex = /(?:wide|portrait)\("([^"]+)"/g;
const slugs = new Set();
let m;
while ((m = slugRegex.exec(src)) !== null) {
  slugs.add(m[1]);
}
slugs.add("approved-campus");

const wideWidths = [480, 768, 1280, 1920];
const portraitWidths = [420, 640, 960];

const slugWidths = new Map();
const lines = src.split("\n");
for (const line of lines) {
  const sm = line.match(/(wide|portrait)\("([^"]+)"/);
  if (sm) {
    const type = sm[1];
    const slug = sm[2];
    slugWidths.set(slug, type === "wide" ? wideWidths : portraitWidths);
  }
}
slugWidths.set("approved-campus", [480, 768, 1280]);

let missing = [];
for (const slug of slugs) {
  const widths = slugWidths.get(slug) || wideWidths;
  for (const w of widths) {
    let checkFile;
    if (slug === "approved-campus") {
      checkFile = path.join(PUBLIC, "assets/approved", `approved-campus-${w}.webp`);
    } else {
      checkFile = path.join(PUBLIC, "assets/images/home", `${slug}-${w}.webp`);
    }
    if (!fs.existsSync(checkFile)) {
      missing.push(checkFile.replace(ROOT + "/", ""));
    }
  }
}

const cssPath = path.join(ROOT, "client/src/index.css");
const css = fs.readFileSync(cssPath, "utf8");
const cssImgRegex = /url\("([^"]+)"\)/g;
let cm;
while ((cm = cssImgRegex.exec(css)) !== null) {
  const decoded = decodeURIComponent(cm[1]);
  const local = path.join(PUBLIC, decoded);
  if (!fs.existsSync(local)) {
    missing.push(local.replace(ROOT + "/", ""));
  }
}

// Home components must use the width helpers from images.ts. A hardcoded width
// (for example `${slug}-960.webp`) can point at a file that does not exist for
// wide photos and leaves a blank image space on the landing page.
const homeDir = path.join(ROOT, "client/src/components/home");
for (const file of fs.readdirSync(homeDir)) {
  if (!file.endsWith(".tsx") || file === "images.ts") continue;
  const text = fs.readFileSync(path.join(homeDir, file), "utf8");
  if (/\/assets\/images\/home\//.test(text) && /-\d+\.webp/.test(text)) {
    missing.push(`client/src/components/home/${file} (hardcoded image width; use fallbackSrc/srcSet)`);
  }
}

// Every direct /assets/... literal in the client source must exist in public/.
const scanDirs = [path.join(ROOT, "client/src")];
const literalRegex = /\/assets\/[A-Za-z0-9_\-/.%]+\.(?:webp|png|jpe?g|svg)/g;
while (scanDirs.length > 0) {
  const dir = scanDirs.pop();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDirs.push(full);
      continue;
    }
    if (!/\.(?:tsx?|css)$/.test(entry.name)) continue;
    const text = fs.readFileSync(full, "utf8");
    let lm;
    while ((lm = literalRegex.exec(text)) !== null) {
      const local = path.join(PUBLIC, decodeURIComponent(lm[0]));
      if (!fs.existsSync(local)) {
        missing.push(local.replace(ROOT + "/", ""));
      }
    }
  }
}

const htmlPath = path.join(ROOT, "client/index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const htmlImgRegex = /href="([^"]+\.(png|webp|jpg|jpeg|svg))"/g;
let hm;
while ((hm = htmlImgRegex.exec(html)) !== null) {
  const local = path.join(PUBLIC, hm[1]);
  if (!fs.existsSync(local)) {
    missing.push(local.replace(ROOT + "/", ""));
  }
}

// Guest discovery photography: each source PNG and every responsive WebP.
const discoveryDir = path.join(PUBLIC, "assets/images/discovery");
const discoveryNames = [
  "school-courtyard",
  "early-learning-playtime",
  "school-soccer-match",
  "computer-lab",
  "chemistry-lab",
  "nursing-midwifery-training",
  "vocational-electrical-training",
];
for (const name of discoveryNames) {
  const source = path.join(discoveryDir, `${name}.png`);
  if (!fs.existsSync(source)) missing.push(source.replace(ROOT + "/", ""));
  for (const w of [480, 768, 1280, 1672]) {
    const file = path.join(discoveryDir, `${name}-${w}.webp`);
    if (!fs.existsSync(file)) missing.push(file.replace(ROOT + "/", ""));
  }
}

if (missing.length > 0) {
  console.error("Missing public images:");
  for (const m of missing) console.error("  " + m);
  process.exit(1);
} else {
  console.log("All referenced public images exist.");
}