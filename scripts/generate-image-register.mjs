import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifestPath = path.join(root, "client/public/assets/images/home/manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const usageById = {
  hero: "Landing page hero background",
  "pillar-operations": "Capabilities / operations imagery",
  "pillar-teaching": "Capabilities / teaching imagery",
  "role-owner": "Roles and stakeholders",
  "role-head-teacher": "Roles and stakeholders",
  "role-teacher": "Roles and stakeholders",
  "role-bursar": "Roles and stakeholders",
  "role-parent": "Roles and stakeholders",
  "role-learner": "Roles and stakeholders",
  "role-admissions": "Roles and stakeholders",
  "role-platform-admin": "Roles and stakeholders",
  "curriculum-main": "Learning and curriculum",
  "curriculum-skills": "Learning and curriculum",
  "curriculum-support": "Learning and curriculum",
  "multi-school": "Multi-school section",
  parents: "Parents and learners",
  "parents-portfolio": "Parents and learners",
  "digital-classrooms": "Digital learning",
  "final-cta": "Final call to action",
};

const rows = manifest.images.map((img) => {
  const files = img.files.map((f) => f.split("/").pop()).join(", ");
  return `| ${files} | ${img.source || "N/A"} | ${img.photographer || "N/A"} | Unsplash | ${img.license || "Unsplash License"} | ${manifest.retrieved || "2026-12-09"} | ${usageById[img.section] || img.section} |`;
});

const register = `# BIG SCHOOLS — Image Asset Register

**Owner:** Aidomex Group Ltd · **Product:** BIG SCHOOLS · **Register date:** ${manifest.retrieved || "2026-12-09"}

All photographs are hosted locally under \`client/public/assets/images/home\`. The source manifest is \`client/public/assets/images/home/manifest.json\`.

| Asset filename | Original source URL | Photographer | Source platform | Licence | Date downloaded | Intended website usage |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join("\n")}

## Approved hero image
- **Files:** \`client/public/assets/approved/approved-campus-480.webp\`, \`approved-campus-768.webp\`, \`approved-campus-1280.webp\`
- **Source:** Original project asset (\`Sunlit Modern School Courtyard\`), BIG SCHOOLS asset pipeline.
- **Licence:** Original project asset (Big Schools).
- **Intended usage:** Preserved landing-page hero background. The hero layout, headline, description and primary CTA are kept unchanged.

## Images pending source verification
The following role photographs are used on the landing page but do not yet have a source URL or licence record in the manifest:

${["teacher-chalkboard", "bursar-office", "admissions-reception"].map((s) => `- \`${s}-{480,768,1280,1920}.webp\` — source record pending verification. Confirm the source and commercial-use permission before production use, or replace with a documented Pexels/Unsplash asset.`).join("\n")}

## Compliance checks
- Confirm commercial-use permission for every asset before production deployment.
- Do not use identifiable children in promotional imagery unless appropriate school/guardian permissions are established.
- Keep this register and the manifest with the project when assets are replaced.
- WebP derivatives are used for responsive delivery. Contact sheet images are local; no third-party hotlinks are used on the website.
`;

fs.mkdirSync(path.join(root, "docs"), { recursive: true });
fs.writeFileSync(path.join(root, "docs/IMAGE_ASSET_REGISTER.md"), register);
console.log("Wrote docs/IMAGE_ASSET_REGISTER.md");
