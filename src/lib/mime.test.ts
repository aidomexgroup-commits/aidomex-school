import { describe, it, expect } from "vitest";
import { htmlToText, parseAddressList, parseEmail, parseHeaders } from "./mime";

const simple = [
  "From: Parent One <parent@example.com>",
  "To: admissions.cleverbrains@bigschools.space",
  "Subject: =?UTF-8?B?QWRtaXNzaW9u?= enquiry",
  "Message-ID: <abc@mail.test>",
  "In-Reply-To: <prior@mail.test>",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "We would like to apply.",
].join("\r\n");

describe("mime parsing", () => {
  it("unfolds headers and decodes encoded subjects", () => {
    const headers = parseHeaders("Subject: hello\r\n world\r\nFrom: a@b.c");
    expect(headers.subject).toBe("hello world");
    expect(headers.from).toBe("a@b.c");
  });

  it("parses a simple message", () => {
    const parsed = parseEmail(simple);
    expect(parsed.subject).toBe("Admission enquiry");
    expect(parsed.fromAddress).toBe("parent@example.com");
    expect(parsed.fromName).toBe("Parent One");
    expect(parsed.rfcMessageId).toBe("<abc@mail.test>");
    expect(parsed.inReplyTo).toBe("<prior@mail.test>");
    expect(parsed.text).toContain("apply");
    expect(parsed.attachments).toHaveLength(0);
  });

  it("extracts attachments and both body alternatives", () => {
    const raw = [
      "From: parent@example.com",
      "To: info.cleverbrains@bigschools.space",
      "Subject: Documents",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="mix"',
      "",
      "--mix",
      'Content-Type: multipart/alternative; boundary="alt"',
      "",
      "--alt",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Plain body",
      "--alt",
      "Content-Type: text/html; charset=utf-8",
      "",
      "<p>HTML body</p>",
      "--alt--",
      "--mix",
      "Content-Type: application/pdf; name=form.pdf",
      'Content-Disposition: attachment; filename="form.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      "SGVsbG8=",
      "--mix--",
      "",
    ].join("\r\n");

    const parsed = parseEmail(raw);
    expect(parsed.text).toBe("Plain body");
    expect(parsed.html).toContain("HTML body");
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0].filename).toBe("form.pdf");
    expect(new TextDecoder().decode(parsed.attachments[0].bytes)).toBe("Hello");
  });

  it("parses address lists with and without display names", () => {
    expect(parseAddressList('"Doe, Jane" <Jane@Example.com>, other@example.com')).toEqual([
      { address: "jane@example.com", name: "Doe, Jane" },
      { address: "other@example.com", name: null },
    ]);
  });

  it("renders HTML as text and drops script content", () => {
    const text = htmlToText("<p>Hello</p><script>alert(1)</script><p>World</p>");
    expect(text).toContain("Hello");
    expect(text).toContain("World");
    expect(text).not.toContain("alert");
  });
});
