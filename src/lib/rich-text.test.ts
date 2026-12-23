import { describe, expect, it } from "vitest";
import { isOverEncoded, repairRichText, sanitizeRichText, textOfRich } from "../../shared/rich-text.js";
import { buildStatements, findDamage, reverse } from "../../scripts/repair-page-text.mjs";

/** What every save did to text before the fix. */
const oldSave = (html: string) => html.split(/(<[^>]*>)/).map((x) => (x.startsWith("<") ? x : x.replace(/&/g, "&amp;"))).join("");

describe("formatted text of school pages", () => {
  it("stays the same however often it is saved", () => {
    for (const html of [
      "<p>Boys&nbsp;&amp; girls, R&D &lt;2026&gt; \"quoted\" it's</p>", "Fees & rules", "<p>5 < 6 > 4</p>", "&amp;amp; &#8217; &rsquo; &#x41;",
      '<p><a href="https://a.test/?x=1&amp;y=2">link</a></p>', "one<div>two</div><div><br></div><div>three</div>", "<ul><li>a</li></ul>",
    ]) {
      const once = sanitizeRichText(html);
      let again = once;
      for (let i = 0; i < 5; i++) again = sanitizeRichText(again);
      expect(again, html).toBe(once);
    }
    expect(sanitizeRichText("<p>Boys&nbsp;&amp; girls</p>")).toBe("<p>Boys &amp; girls</p>");
    expect(sanitizeRichText("one<div>two</div>")).toBe("one<br>two");
    expect(sanitizeRichText("<p><br></p><p>&nbsp;</p>")).toBe("");
    expect(textOfRich("<p>&nbsp;</p>")).toBe("");
  });

  it("lets no harmful HTML through, also when it arrives encoded", () => {
    const attacks = [
      "<script>alert(1)</script>", "<scr<!-- -->ipt>alert(1)</script>", "<img src=x onerror=alert(1)>", '<p onclick="alert(1)" style="x">a</p>',
      '<a href="javascript:alert(1)">a</a>', '<a href="&#106;avascript:alert(1)">a</a>', '<a href="java&#10;script:alert(1)">a</a>',
      '<a href="https://a.test/&quot; onmouseover=&quot;alert(1)">a</a>', "&lt;script&gt;alert(1)&lt;/script&gt;", "&#60;img src=x onerror=alert(1)&#62;",
      "&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;", '<svg onload=alert(1)>', '<p title="><img src=x onerror=alert(1)>">a</p>', "<iframe src=//evil.test>",
    ];
    for (const attack of attacks) for (const clean of [sanitizeRichText(attack), repairRichText(attack), sanitizeRichText(repairRichText(attack))]) {
      const tags = clean.match(/<[^>]*>/g) || [];
      for (const tag of tags) expect(tag, attack).toMatch(/^<(\/?(p|a|br)|a href="https:\/\/[^"]*" rel="noopener noreferrer nofollow" target="_blank")>$/);
      expect(clean.replace(/<[^>]*>/g, ""), attack).not.toMatch(/[<>]/);
    }
  });

  it("does not leave half a character code when long text is cut", () => {
    expect(sanitizeRichText(`<p>${"a".repeat(10)} &amp; b</p>`, 16)).toBe(`<p>${"a".repeat(10)}`);
  });

  it("repairs text however often it was encoded, and leaves good text alone", () => {
    const good = "<p>Boys &amp; girls learn here</p>";
    let stored = "<p>Boys&nbsp;&amp; girls learn&nbsp;here</p>";
    for (let i = 0; i < 4; i++) {
      stored = oldSave(stored);
      expect(isOverEncoded(stored)).toBe(true);
      expect(repairRichText(stored)).toBe(good);
    }
    expect(isOverEncoded(good)).toBe(false);
    expect(isOverEncoded("Q&amp;A; R&amp;D")).toBe(false);
  });

  it("lists only damaged fields and writes guarded statements", () => {
    const rows = [
      { id: "t1", slug: "a", name: "A", about_json: JSON.stringify({ mission: "It's&amp;amp;nbsp;ours", vision: "R&amp;D", shortIntro: "&amp;nbsp;" }), admissions_profile_json: null },
      { id: "t2", slug: "b", name: "B", about_json: "broken", admissions_profile_json: JSON.stringify({ intro: "x&amp;nbsp;y" }) },
    ];
    const found = findDamage(rows);
    expect(found.map((f: any) => [f.slug, f.field, f.after])).toEqual([["a", "mission", "It's ours"], ["b", "intro", "x y"]]);
    const sql = buildStatements(found);
    expect(sql).toHaveLength(4);
    expect(sql[0]).toContain("'It''s ours'");
    expect(reverse(found)[0].after).toBe("It's&amp;amp;nbsp;ours");
    expect(() => buildStatements([{ ...found[0], field: "x') --" }])).toThrow();
  });
});
