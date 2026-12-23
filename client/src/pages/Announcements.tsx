import { useState } from "react";
import type { FormEvent } from "react";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { Loaded, PageTitle, SELECT, showDay, useLoad, useSave } from "../lib/load";

const READERS: Record<string, string> = { all: "Everybody", parents: "Parents", students: "Students", staff: "Staff" };

export default function Announcements() {
  const from = useLoad("/comm/announcements");
  const { busy, save, messages } = useSave();
  const [writing, setWriting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [v, setV] = useState({ title: "", body: "", audience: "parents" });
  const list: any[] = from.data?.announcements || [];
  const post = async (e: FormEvent) => {
    e.preventDefault();
    if (await save("/comm/announcements", "POST", v, "The announcement is published.")) { setWriting(false); setV({ title: "", body: "", audience: "parents" }); from.reload(); }
  };
  return (
    <div className="space-y-5">
      <PageTitle title="Announcements" />
      {messages}
      {from.data?.canPost && !writing && <Button onClick={() => setWriting(true)}>Write an announcement</Button>}
      {writing && (
        <Card className="p-5 text-sm">
          <form className="space-y-4" onSubmit={(e) => void post(e)}>
            <label className="block font-medium text-text">Who may read it<select className={SELECT} value={v.audience} onChange={(e) => setV({ ...v, audience: e.target.value })}>{Object.entries(READERS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label className="block font-medium text-text">Title<Input className="mt-1" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={200} required /></label>
            <label className="block font-medium text-text">Message<textarea className={SELECT} rows={5} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} maxLength={5000} required /></label>
            <p className="text-text-muted">It reaches the whole school group you choose, not only your classes. Do not write private details about a child.</p>
            <div className="flex gap-2"><Button disabled={busy}>Publish</Button><Button type="button" variant="secondary" onClick={() => setWriting(false)}>Cancel</Button></div>
          </form>
        </Card>
      )}
      <Loaded from={from} empty={!list.length && "There are no announcements."}>
        <ul className="space-y-3">
          {list.map((a) => (
            <li key={a.id}><Card className="p-5 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="font-semibold text-text">{a.title}</h2>{(from.data.canPost || from.data.canRemove) && <Badge>{READERS[a.audience] || a.audience}</Badge>}</div>
              <p className="text-text-muted">{[a.author, showDay(a.published_at)].filter(Boolean).join(", ")}</p>
              <p className="mt-3 whitespace-pre-wrap break-words">{a.body}</p>
              {from.data.canRemove && (removing === a.id
                ? <div className="mt-3 flex items-center gap-2"><span>Remove it for everybody?</span><Button size="sm" disabled={busy} onClick={async () => { if (await save(`/comm/announcements/${a.id}`, "DELETE", undefined, "The announcement is removed.")) { setRemoving(null); from.reload(); } }}>Remove</Button><Button size="sm" variant="secondary" onClick={() => setRemoving(null)}>Keep</Button></div>
                : <button className="mt-3 font-medium text-brand hover:underline" onClick={() => setRemoving(a.id)}>Remove</button>)}
            </Card></li>
          ))}
        </ul>
      </Loaded>
    </div>
  );
}
