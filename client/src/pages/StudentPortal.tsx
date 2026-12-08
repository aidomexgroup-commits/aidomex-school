import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";

export default function StudentPortal() {
  const [student, setStudent] = useState<any>(null);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const s = await api("/portal/student/me");
        setStudent(s.student);
        if (s.student?.id) {
          const a = await api(`/portal/students/${s.student.id}/attendance`);
          setAttendance(a.attendance || []);
        }
        const ann = await api("/comm/announcements");
        setAnnouncements(ann.announcements || []);
      } catch (e: any) { setError(e.message); }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Student Portal</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <Card>
        <h2 className="font-semibold mb-2">My Profile</h2>
        {student ? <p className="text-sm">{student.first_name} {student.last_name} — {student.status}</p> : <p className="text-text-muted text-sm">No linked student profile.</p>}
      </Card>
      <Card>
        <h2 className="font-semibold mb-2">Attendance</h2>
        <ul className="text-sm">{attendance.map((a:any)=><li key={a.id} className="py-1">{a.date} — {a.status}</li>)}{attendance.length===0 && <li className="text-text-muted">No attendance records.</li>}</ul>
      </Card>
      <Card>
        <h2 className="font-semibold mb-2">Announcements</h2>
        <ul className="text-sm">{announcements.map((a:any)=><li key={a.id} className="py-1"><strong>{a.title}</strong>: {a.body}</li>)}{announcements.length===0 && <li className="text-text-muted">No announcements.</li>}</ul>
      </Card>
    </div>
  );
}