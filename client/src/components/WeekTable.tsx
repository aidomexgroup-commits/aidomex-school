import Card from "./ui/Card";

export type Lesson = { id: string; day: number; period: number; startTime: string | null; endTime: string | null; room: string | null; className?: string; subjectName: string | null; isBreak?: number; isAssembly?: number };
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function LessonLine({ l }: { l: Omit<Lesson, "day"> }) {
  const what = l.isBreak ? "Break" : l.isAssembly ? "Assembly" : l.subjectName || "Lesson";
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 py-2">
      <span className="w-28 shrink-0 text-text-muted">{l.startTime ? `${l.startTime}${l.endTime ? `–${l.endTime}` : ""}` : `Period ${l.period}`}</span>
      <span className="font-medium text-text">{what}</span>
      <span className="text-text-muted">{[l.className, l.room && `Room ${l.room}`].filter(Boolean).join(", ")}</span>
    </li>
  );
}

/** A week as one card per day, which reads the same on a phone. */
export default function WeekTable({ lessons }: { lessons: Lesson[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {DAYS.map((name, day) => ({ name, items: lessons.filter((l) => l.day === day) })).filter((d) => d.items.length).map((d) => (
        <Card key={d.name} className="p-4 text-sm">
          <h2 className="font-semibold text-text">{d.name}</h2>
          <ul className="mt-1 divide-y divide-border">{d.items.map((l) => <LessonLine key={l.id} l={l} />)}</ul>
        </Card>
      ))}
    </div>
  );
}
