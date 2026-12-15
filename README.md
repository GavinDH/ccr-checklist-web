# CCR Checklist (web)

A browser-only version of the **CCR Checklist** app (`ccr-checklist_native`),
built with **React + TypeScript** (Vite). It provides safety-focused,
timestamped pre-dive checklists for closed-circuit rebreathers, including cell
millivolt capture and a linearity worksheet.

It has **no backend server and no account**: everything is stored **on your
device**, in the browser's storage (IndexedDB), in place of the native app's
PHP/MySQL backend and SQLite database. Nothing is uploaded. *Settings → Back
up* saves everything to one file, and *Restore* reads it back (also on another
device).

> Earlier versions stored everything in Google Drive. The last of them is
> commit [`a9c9aa6`](../../tree/a9c9aa63e75c7fa51033f6c1b078393955598aec) ("Scan: fix rejected readings
> when most digits are 1s"), to bring back later; the storage layer (`FileBackend`) is kept, so a Drive backend can
> be plugged in again.

- **Checklist definitions** are JSON files in a `Checklists` folder (same
  format as the native app's `ChecklistDefinition`). Every user can create and
  edit their own in the app's checklist editor, or import a `.json` file.
- **Every session you start** is saved as a readable Markdown file in a
  `Sessions` folder. The file is updated on every confirmed check and renamed
  with its status (`ONGOING` → `COMPLETED` / `ABANDONED`).
- **Setups** (weighting & trim) are readable Markdown files in a `Setups`
  folder: one page per unique gear configuration (sidemount / backmount single
  / doubles, CCR / open circuit, suit, cylinders, lights and accessories, salt /
  fresh water), with where every piece of lead goes and a history of each lead
  change and each logged dive. Setups you log as "happy" are listed under
  *Balanced*, the rest under *Needs tuning*.
- **Photos** are optional. On a millivolt step, *Scan* opens the camera and
  reads the cell mV live on the device (no upload to any OCR service): hold
  the millivolts row (line 3 on a Shearwater, below the PPO2) in the guide
  box, recognised numbers are outlined, and once the same values were read a
  few times you can use them. The frame is kept as a photo. Steps such as the
  negative and positive check can ask for a *before* photo and an *after*
  photo a few minutes later, with a countdown. Photos are saved as JPEGs in a
  `Photos` folder and listed in the session file; nothing is blocked if you
  skip them.
- **Settings** (enabled rebreathers, cell deviation threshold, theme, diver
  name) live in `settings.json`.
- Every file keeps a readable format (Markdown or JSON), also inside a backup:
  each session lists each check with its confirmation time, recorded
  millivolts, linearity result and notes.

The build output is a static site (`dist/`) that can be hosted anywhere.

---

## Features (matching the native app)

| Native app | Web app |
| --- | --- |
| **Home**: checklist history, *Start New CCR Checklist* | Same. History comes from the stored sessions |
| **Checklists**: enable the rebreather checklist you use | Same, except every checklist is enabled unless switched off (the switched-off ones are stored in `settings.json`); checklists can be added, imported, edited and deleted |
| **Start**: pick rebreather + mode (*Guided*: one enforced step at a time; *Regular*: full checklist, any order) | Same |
| **Session**: confirm each check (timestamped), cell mV in air / oxygen, linearity worksheet (`air mV / 0.21`, ±threshold warning, never blocking), auto-complete when all checks are done, *Mark Session Abandoned* | Same, plus optional notes and value inputs (`input` items), saved after every confirmation |
| **Settings**: light/dark theme, cell deviation threshold (default 5%, 1–25), safety disclaimer, remove all previous checklists, app info | Same, plus diver name, storage use, back up and restore |
| **Checklist Admin** (server-side, admin users only) | **Checklist editor** for every user: details, items, reorder, notes, calibration/linearity groups, value inputs, raw JSON mode |
| Account sync, CCR requests from the backend | Not available: everything stays on the device (back up / restore to move it) |

## How it works

The app keeps a small set of files, as if in a folder, in the browser's
IndexedDB on the device (photos as JPEG bytes, everything else as text):

```
├── settings.json    (switched-off checklists, threshold, theme, diver)
├── Checklists/
│   └── kiss-sidewinder-pre-dive.json
├── Sessions/
│   ├── 2026-12-11 1430 - Kiss Sidewinder Protec - COMPLETED.md
│   └── 2026-12-12 0815 - Kiss Sidewinder Protec - ONGOING.md
├── Setups/
│   └── Sidemount CCR drysuit.md
└── Photos/
    └── 2026-12-12 0815 - Kiss Sidewinder Protec - 8 Perform negative check on air - before 081702.jpg
```

The first time it opens, the app writes default settings and the *Kiss
Sidewinder Protec* checklist from the native app. The data belongs to that
browser on that device: another phone, or another browser on the same phone,
starts empty (use a backup to move it).

**Keeping the data.** The app asks the browser to keep its storage
(`navigator.storage.persist()`). Safari may clear the storage of a website
that hasn't been opened for a few weeks, but not of an app added to the home
screen, so on an iPhone put the app on the home screen and make a backup now
and then. *Settings* shows how much space is used.

**Backups** (*Settings → Back up*) are one JSON file,
`ccr-checklist-backup-YYYY-MM-DD.json`, with every file in it (text as text,
photos as base64). On an iPhone it is saved in the Files app. *Restore from
backup* replaces everything on the device with the backup's files.

### Checklist format (`Checklists/*.json`)

```json
{
  "id": "kiss-sidewinder-pre-dive",
  "name": "Kiss Sidewinder Protec",
  "rebreather": "Kiss Sidewinder",
  "version": "2026.1",
  "description": "Based on Protec (Adapted from Edd Sorenson)",
  "author": "CCR Checklist Core",
  "items": [
    {
      "id": "turn-on-computer-air-millivolts",
      "title": "Turn on computer, note millivolts",
      "detail": "Assure cells mesure AIR. Write down the millivolts for all cells",
      "criticality": "critical",
      "cellCalibration": { "enabled": true, "groupId": "kiss-sidewinder-linearity", "phase": "air", "cellCount": 3 },
      "notesEnabled": true
    },
    { "id": "computer-batery", "title": "Check voltage", "detail": "…", "criticality": "critical" },
    {
      "id": "verify-cell-linearity",
      "title": "Verify cell linearity",
      "detail": "…",
      "criticality": "critical",
      "linearityCheck": { "enabled": true, "groupId": "kiss-sidewinder-linearity", "cellCount": 3 }
    }
  ]
}
```

- `criticality`: `standard` | `critical` (kept for compatibility with the native app; the web app does not show it)
- `cellCalibration`: records cell millivolts; `phase` is `air`, `oxygen` or `both`, with 3–5 cells.
- `linearityCheck`: compares the air and oxygen mV recorded by calibration items
  with the same `groupId`.
- `photoPair` (optional): `{ "enabled": true, "waitMinutes": 2 }` offers a
  before photo and an after photo `waitMinutes` later (1–60, default 2). The
  built-in Kiss checklist turns it on for the negative and positive checks; you
  can switch it on for any step in the checklist editor.
- `input` (optional): `{ "type": "number" | "text" | "choice", "label", "unit", "options", "validationRules" }`.
  Validation rules (`min`, `max`, `range`, `regex`, `required`) produce warnings only.
- Add a hand-written file with **Import** on the Checklists page.
- The app tolerates hand-written files: missing ids are generated, and unknown
  fields are ignored. Broken files are listed with the error instead of crashing.

### Setup files (`Setups/*.md`)

Each file is one gear configuration. It starts with the status (Balanced /
Needs tuning / Not dived yet / Lead changed), total lead split left · centre ·
right, the next change you planned, the configuration, a table of where each
weight sits, and the full history (newest first): every lead change with the
reason and what moved, and every logged dive with how it felt and what you
want to change. The app refuses a second page for the same configuration (the
name, lead and notes don't count), so each configuration keeps one history.
The app's data follows the same `ccr-checklist-data` marker as session files.

### Session files (`Sessions/*.md`)

Each file contains:

1. a summary table: status, rebreather, checklist + version, mode, diver,
   start/completion time, progress;
2. every check with ✅/⬜, its confirmation time (to the second), a table of the
   recorded cell millivolts, the linearity worksheet with verdict, entered
   values and notes, and the names of any photos (in `Photos/`) with the
   time between the before and after photos;
3. a JSON block at the end that the app uses to reopen the session. **Don't
   edit below the marker line.**

Deleting a session from the app also deletes its photos.

### Reading millivolts with the camera

The camera picture is read in the browser with [tesseract.js](https://github.com/naptha/tesseract.js).
The engine and English model are copied from `node_modules` into `public/ocr`
before every `dev` and `build` (`npm run ocr-assets`), so the app never loads
them from a CDN. They are downloaded only the first time someone scans (about
7 MB, then cached by the browser).

Several times a second the app takes the guide box plus a margin around it
(about one box height above and below, so a row held a little high or low is
still read) and turns it black-on-white. It uses the brightest colour channel,
so green, yellow, red or white digits all work. Each pixel is compared with
its own surroundings rather than with one threshold, so a bright bezel or glare
in the box doesn't hide the digits, at two neighbourhood sizes to suit both
small (far) and large (close) digits. The first way tried keeps only pixels in
the digits' own colour (the brightest colour in the box), and only their
bright cores: on a dark screen the glow of the digits can join the 1 and 0 of
"10", and a label in another colour right above them (Shearwater's purple
"MILLIVOLTS") can touch them. The scanner stays with the way that read last and
tries another after two frames in a row without a reading. It then splits the picture into
shapes:

- shapes of digit height whose bottoms line up form a row (a tilted phone is
  fine); the row nearest the guide box is read first;
- short shapes such as fragments of the "MILLIVOLTS" label are dropped, and
  shapes touching the edges (bezel, cut-off digits) are ignored;
- small filled squares on the baseline are decimal points, so the decimal is
  placed where the screen shows it;
- each number is read on its own; when the reader returns fewer digits than
  there are digit shapes (a "1" is easily lost), the digits are read one by
  one, and a narrow upright shape is a 1. "Narrow" is measured against the
  row's other digits; as millivolts like `11.1 10.0 10.3` are mostly 1s, the
  widths are first split into 1s and wider digits.

A row is only accepted when all values are in the expected range (air
6.5–13 mV, also for the negative check on air; 100% oxygen above 30 mV) and written the same way (`8 10.0 12.6` is a
misread). Readings are voted on per cell over the last ten frames: a value is
offered once it leads in at least three frames and most of them.

Phones with several back lenses can switch between them by themselves (the
picture jumps); the button at the top right picks a camera, and the choice is
remembered on that device. The camera needs https (or localhost). *Choose a photo* reads an existing
picture instead; that is less reliable because the whole picture is searched.
Always check the filled-in values against your computer.

A copy of the checklist definition is stored inside each session, so editing
or deleting a checklist never changes past sessions.

### On the home screen

The first time the site is opened on a phone, a short guide explains how to
put it on the home screen (it then opens full screen, like an app):

- **iPhone/iPad**: Safari has no install button for websites, so the guide
  walks through Share → *Add to Home Screen* → *Add*, one step at a time;
- **Android**: in Chrome a single *Install app* button; in other browsers the
  steps via the ⋮ menu.

*Not now* or *Done* hides it for good on that device (remembered in the
browser); *Settings → Add to home screen* shows it again. It never shows on a
computer or inside the installed app. `public/manifest.webmanifest` and the
icons in `public/icons/` give the installed app its name and icon.

### Sharing a session

The share button on a session (and *Share as image or PDF* below a finished
one) makes a report with every check, its time, values, millivolt and
linearity tables, notes and photos:

- **Image** (the default): one long PNG, handy in a chat;
- **PDF**: A4 pages, breaking between checks, ready to print or send.

*Share* opens the phone's own share sheet (iPhone and Android: Messages,
WhatsApp, Mail, Save to Files, AirDrop, …). On an iPhone, *Save to Photos*
(image) opens the same sheet, where *Save Image* puts the picture in Photos (a
download would land in Files); *Save to Files* (PDF) downloads the file. Where
the browser can't share files (most desktop browsers) the button downloads the
file instead. The
report is drawn in the browser; nothing is uploaded.

---

## Development

```bash
npm install
npm run dev                  # http://localhost:5173
npm test                     # unit tests (formats, store, local storage against a fake IndexedDB)
npm run build                # static site in dist/
npm run preview              # serve the production build
```

### Project layout

```
src/
  storage/
    FileBackend.ts          minimal file-system interface
    LocalBackend.ts         IndexedDB implementation (on the device), backup export / restore
    MemoryBackend.ts        in-memory implementation (tests)
    ChecklistStore.ts       app logic: folders, settings, checklists, sessions
  lib/
    types.ts                domain model (ported from the native app)
    checklists.ts           checklist JSON validation, input validation, default Kiss Sidewinder checklist
    cellCalibration.ts      millivolt parsing + linearity math (ported from the native app)
    sessions.ts             session lifecycle: complete item, auto-complete, abandon, linked calibration values
    sessionFile.ts          session ⇄ human-readable Markdown file, file names, file metadata
    ocr.ts                  tesseract.js engine (queued), number picking per phase
    scan.ts                 live scanning: shapes, rows, decimal points, per-number reading, per-cell voting
    image.ts                photo compression, black/white preparation, splitting a line into numbers
    settings.ts             settings.json parsing with defaults
    report.ts               session report drawn on a canvas (one image, or cut into A4 pages)
    pdf.ts                  minimal PDF writer (one JPEG per A4 page)
    backup.ts               backup file format and checks
  pages/                    Home, Checklists, Checklist editor, Start, Session, Settings
```

## Deployment

The app is a static site. Any host works.

- **GitHub Pages:** enable *Settings → Pages → Source: GitHub Actions*. The **Deploy
  to GitHub Pages** workflow then publishes the app on every push to `main`;
  you can also run it by hand from the Actions tab. (Pages on a private
  repository needs a paid GitHub plan.)
- **Netlify / Cloudflare Pages / Vercel:** build command `npm run build`,
  output directory `dist`.
- **Anything else:** upload the contents of `dist/`. Asset paths are relative
  and routing uses `#/…` URLs, so no rewrite rules are needed.

## Notes & limitations

- Data is stored per browser and per site address: the home-screen app and
  Safari on the same iPhone share it, but a different browser does not.
- The app needs an internet connection only to load; once loaded, checklists
  are saved on the device. It has no offline mode yet (no service worker), so
  open it once while online.
- Private browsing can block or wipe the storage.

## Safety

The user is always responsible for their own rebreather setup and safety
checks. This application is a support tool only and does not guarantee
correctness or safety. Always follow manufacturer procedures and certified
training practices.
