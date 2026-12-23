import { apiBlob, apiForm } from "./api";

export const CATEGORY: Record<string, string> = {
  fault: "Something does not work", account: "My account or sign-in", school_setup: "Setting up my school",
  billing: "Plan or payment", question: "Another question", child_safety: "Child safety (urgent)",
};
export const PRIORITY: Record<string, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
export const STATUS: Record<string, string> = { new: "New", open: "Open", waiting: "Waiting for your answer", resolved: "Resolved", closed: "Closed" };

export type Message = { id: string; fromStaff: boolean; private: boolean; author: string | null; body: string; createdAt: string; files: { id: string; name: string; size: number }[] };
export type Ticket = { id: string; number: number; subject: string; category: string; priority: string; status: string; schoolName: string | null; shared: boolean; mergedInto: number | null; createdAt: string; updatedAt: string; person?: string };

export const FILE_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Sends the files of one message. The message is already saved, so failures are reported and not repeated. */
export async function sendFiles(path: string, messageId: string, files: File[]): Promise<string> {
  const failed: string[] = [];
  for (const file of files) {
    const form = new FormData();
    form.set("messageId", messageId);
    form.set("file", file);
    try { await apiForm(path, form); } catch (e: any) { failed.push(`${file.name}: ${e?.message || "not sent"}`); }
  }
  return failed.length ? `Your message was sent, but not every file. ${failed.join(" ")}` : "";
}

/** Files are private, so they are fetched with the session instead of by a plain link. */
export async function saveToDevice(path: string, name: string): Promise<void> {
  const url = URL.createObjectURL(await apiBlob(path));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
