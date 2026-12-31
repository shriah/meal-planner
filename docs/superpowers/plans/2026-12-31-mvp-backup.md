# MVP track C: backup and restore

Goal: save everything to a file and restore it on this or another browser. All data is in IndexedDB, so today clearing the
browser loses it.

## Behaviour

- `/settings` (gear in the navigation) has a **Backup** section.
  - **Save to a file** downloads `food-planner-backup-<date>.json`, and asks the browser to keep the data.
  - **Restore from a file** checks the file, then shows its date, dishes, rules and weeks next to what is here now, and says
    it replaces everything. Only the confirm button changes data. Every open tab then reloads and shows the restored data.
  - A wrong, damaged, too large or newer file gets one plain sentence, and nothing changes.
- Until a first backup, a browser that holds a saved week shows a small dot on the gear, and the section says so.

## Design

- **Snapshot** (`src/services/snapshot.ts`): plain JSON `{ format, formatVersion, databaseVersion, createdAt, tables }`, where
  `tables` is every table of the Dexie schema with its rows, read in one transaction. No files, no interface: accounts sync it.
- **Older snapshots use the real upgrades.** `db` becomes a `VersionedDexie`: it remembers each `version().stores().upgrade()`
  it was given and can declare them again on a database of another name. A snapshot is loaded into a temporary database at its
  own version, which is then opened at today's version, so Dexie runs the same upgrades. A same-version snapshot takes the
  same path, so a duplicate or missing key is found on the copy.
- **Checks, all before the real database is touched:** size, JSON, envelope (Zod), version, exactly the tables of that version,
  the copy and its upgrades, then each upgraded row (`src/db/row-schemas.ts`). Row schemas ask for what the app cannot run
  without and keep unknown fields; a table without a schema only gets the general checks. Rule specs are not checked:
  planning already names and skips a bad one.
- **Replace** is one transaction over all tables: clear, then add. Any error aborts it.
- **After a restore** each tab reloads, told by a `BroadcastChannel`. A reload also drops what would write old data back: a
  plan being generated, an open form.
- **Secrets**: only IndexedDB is read. The Gemini key is in `localStorage`, so it is never in a snapshot; a test holds this.
- **Last backup date** is about this browser, so it is in `localStorage`, not in the data. A restore sets it to the file's date.
- **Persistent storage** is asked for on save and on restore, not at start: Firefox shows a prompt, which needs a reason.

## Tests

Round trip of the seeded library with a plan; a v28 and a v13 snapshot upgraded; a table added by a later version included;
refusals (wrong, damaged, newer, too large, missing table, bad row, duplicate key) and a failure during the replace leave every
table as it was; no secret in a snapshot; the section's save, preview, cancel, confirm and error; the reload signal.

## Left out

Automatic or scheduled backups, encryption, merging, restoring only some data, choosing among kept backups.
Known limit: IndexedDB does not tell its next id, so on another browser a new dish can get the id of the newest dish deleted
before the backup, and a past week that still names it would show the new dish.

No Dexie version is used.
