/**
 * Homepage photography. Every entry maps to WebP derivatives in
 * `public/assets/images/home` and is documented (photographer, source,
 * licence) in `public/assets/images/home/manifest.json`.
 */
export type HomeImage = {
  slug: string;
  widths: number[];
  alt: string;
};

const BASE = "/assets/images/home";
const APPROVED_BASE = "/assets/approved";

const wide = (slug: string, alt: string): HomeImage => ({
  slug,
  widths: [480, 768, 1280, 1920],
  alt,
});

const portrait = (slug: string, alt: string): HomeImage => ({
  slug,
  widths: [420, 640, 960],
  alt,
});

export const heroImage = wide(
  "hero-classroom-nigeria",
  "A teacher guiding secondary school learners through a lesson in a bright Nigerian classroom",
);

export const pillars = {
  operations: wide(
    "admin-collaboration",
    "Two school administrators reviewing student records together at a laptop",
  ),
  teaching: wide(
    "early-years-ghana",
    "An African teacher guiding young learners through a drawing activity at a classroom table",
  ),
};

export const roles = {
  owner: portrait("school-owner", "An African school proprietor standing confidently in a teal polo shirt"),
  headTeacher: portrait("head-teacher", "An African head teacher smiling with her arms folded in a bright office"),
  teacher: wide("teacher-chalkboard", "An African teacher writing on a chalkboard while learners follow along"),
  bursar: wide("bursar-office", "A school bursar reviewing fee receipts and a ledger at a desk with a laptop"),
  parent: portrait("mother-daughter", "A mother holding her daughter close outside their home in Abuja"),
  learner: portrait("learner-portrait", "A smiling Ghanaian schoolboy giving a peace sign"),
  admissions: wide("admissions-reception", "An admissions officer speaking with a parent at a school reception desk"),
  platformAdmin: portrait("tech-learner", "A young African technologist holding a laptop"),
};

export const curriculumImages = {
  main: wide(
    "classroom-wide",
    "Learners concentrating at their desks in a sunlit classroom",
  ),
  skills: wide(
    "learners-drawing",
    "Children drawing and colouring together at a table",
  ),
  support: wide(
    "teacher-one-to-one",
    "A teacher helping a pupil work through an exercise book",
  ),
};

export const multiSchoolImage = wide(
  "school-community",
  "Secondary school students in uniform standing together on their campus",
);

export const parentImage = portrait(
  "parent-child",
  "A parent and child in white shirts standing against a warm yellow wall",
);

export const portfolioImage = portrait(
  "after-school",
  "A Ghanaian schoolchild photographed after school",
);

export const digitalImage = wide(
  "library-study",
  "Two students studying together at a table in a school library",
);

export const finalCtaImage = wide(
  "campus-joy",
  "A child leaping joyfully on a school field",
);

export const srcSet = (image: HomeImage) =>
  image.widths.map((w) => `${BASE}/${image.slug}-${w}.webp ${w}w`).join(", ");

export const fallbackSrc = (image: HomeImage) =>
  `${BASE}/${image.slug}-${image.widths.includes(1280) ? 1280 : image.widths[image.widths.length - 1]}.webp`;

export const approvedHero = {
  slug: "approved-campus",
  widths: [480, 768, 1280],
  alt: "Sunlit Modern School Courtyard — the approved BIG SCHOOLS hero photograph",
};

export const approvedSrcSet = (image: typeof approvedHero) =>
  image.widths.map((w) => `${APPROVED_BASE}/approved-campus-${w}.webp ${w}w`).join(", ");

export const approvedFallbackSrc = (image: typeof approvedHero) =>
  `${APPROVED_BASE}/approved-campus-${image.widths[image.widths.length - 1]}.webp`;

/**
 * Seven locally supplied education photographs used on the guest landing page.
 * Originals are preserved in `public/assets/images/discovery/*.png`; delivery
 * uses the WebP derivatives below. All sources are 1672 x 941 pixels.
 */
export type DiscoveryImage = {
  name: string;
  widths: number[];
  width: number;
  height: number;
  alt: string;
};

const DISCOVERY_BASE = "/assets/images/discovery";
const discoveryWidths = [480, 768, 1280, 1672];

const discovery = (name: string, alt: string): DiscoveryImage => ({
  name,
  widths: discoveryWidths,
  width: 1672,
  height: 941,
  alt,
});

export const discoveryImages = {
  courtyard: discovery(
    "school-courtyard",
    "Sunlit school courtyard with learners walking between modern campus buildings",
  ),
  earlyLearning: discovery(
    "early-learning-playtime",
    "Young children enjoying guided play-based early learning activities",
  ),
  soccer: discovery(
    "school-soccer-match",
    "School learners playing a friendly football match on a campus field",
  ),
  computerLab: discovery(
    "computer-lab",
    "Students building practical digital skills in a bright computer laboratory",
  ),
  chemistryLab: discovery(
    "chemistry-lab",
    "A teacher and learners collaborating during a hands-on chemistry lesson",
  ),
  nursingTraining: discovery(
    "nursing-midwifery-training",
    "Healthcare trainees practising CPR on a training mannequin in a clinical class",
  ),
  electricalTraining: discovery(
    "vocational-electrical-training",
    "Vocational learners practising hands-on electrical installation and wiring",
  ),
};

export const discoverySrcSet = (image: DiscoveryImage) =>
  image.widths.map((w) => `${DISCOVERY_BASE}/${image.name}-${w}.webp ${w}w`).join(", ");

export const discoveryFallbackSrc = (image: DiscoveryImage) =>
  `${DISCOVERY_BASE}/${image.name}-${image.widths.includes(1280) ? 1280 : image.widths[image.widths.length - 1]}.webp`;
