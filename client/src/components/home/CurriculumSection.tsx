import { SectionHeading } from "./primitives";
import { curriculumImages, fallbackSrc, srcSet } from "./images";

export default function CurriculumSection() {
  return (
    <section id="curriculum" className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Learning & Curriculum"
          title="Curriculum and Skills at the Centre"
          intro="BIG SCHOOLS supports academic achievement alongside competency development: critical thinking, creativity, collaboration, communication and lifelong learning."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {[
            { img: curriculumImages.main, caption: "Competent, engaged learners at their desks in a modern classroom." },
            { img: curriculumImages.skills, caption: "Children drawing and colouring together, building practical skills." },
            { img: curriculumImages.support, caption: "A teacher helping a pupil work through an exercise book, one-to-one." },
          ].map((x) => (
            <figure key={x.img.slug} className="overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)]">
              <img
                src={fallbackSrc(x.img)}
                srcSet={srcSet(x.img)}
                sizes="(min-width: 1024px) 33vw, 100vw"
                alt={x.img.alt}
                width={1280}
                height={720}
                loading="lazy"
                className="aspect-[16/9] w-full object-cover"
              />
              <figcaption className="p-5">
                <p className="text-sm text-text-muted">{x.caption}</p>
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {[
            "Versioned curriculum frameworks with source provenance",
            "Competency evidence and learner portfolios",
            "Rubrics, moderation and report cards",
            "School-selected frameworks and grading policies",
          ].map((x) => (
            <div key={x} className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-surface p-4 text-sm text-text-muted shadow-[var(--shadow-card)]">
              <span className="text-emerald">✓</span>
              {x}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
