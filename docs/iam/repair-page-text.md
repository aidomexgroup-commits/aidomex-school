# Repairing school page text

Older versions encoded page text again at every save, so pages show
`&amp;amp;nbsp;`. New saves no longer do this. Text that is already damaged
stays damaged until the repair below is run.

1. Deploy the new version first. The old version would damage the text again.
2. Back up the database.
3. Preview. This only reads, and shows each text now and after:
   `node scripts/repair-page-text.mjs --target staging`
4. Repair. It shows the preview again and asks you to type the target's name:
   `node scripts/repair-page-text.mjs --target staging --apply`
5. Look at some school pages, then do steps 2 to 4 with `--target production`.

**Undo:** `--apply` first saves the old text in `backups/page-text-….json`.
`node scripts/repair-page-text.mjs --target staging --undo <that file>`

- Only damaged fields change, and only if they still hold the text shown in the
  preview. A text that a school edits meanwhile is left alone, also by the undo.
- A school with the editor open must reload before it can save.
- Each repaired school gets one audit entry, `tenant.page_text_repaired`.
- Text that an old save cut off cannot be brought back. The preview marks it.
