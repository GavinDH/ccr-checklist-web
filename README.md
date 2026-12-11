# CCR Checklists (web)

A browser-only checklist app built with **React + TypeScript** (Vite). It has
**no backend server**: everything is stored in the signed-in user's **Google
Drive**.

- **Checklist templates** are plain Markdown files (or Google Docs) that you
  write yourself in a Drive folder.
- **Every checklist you start** is saved as a file in a `Runs` folder, updated
  as you go, and renamed with its final status when you finish or abort it.
- **Settings** (title, item statuses, default operator) live in a
  `settings.json` file in the same folder.
- All files are human-readable. If the app is ever unavailable, you can still
  open the files in Drive and see every checklist, status, comment and
  timestamp.

The build output is a static site (`dist/`) that can be hosted anywhere: GitHub
Pages, Netlify, Cloudflare Pages, an S3 bucket or any web server.

---

## How it works

```
Browser (this app)  ── OAuth token ──▶  Google Identity Services
        │
        └── Drive REST API v3 (fetch) ──▶  Google Drive
                                            └── CCR Checklists/
                                                ├── README.md        (explains the folder)
                                                ├── settings.json    (app configuration)
                                                ├── Templates/
                                                │   ├── Example - Daily check.md
                                                │   └── <your checklists>.md / Google Docs
                                                └── Runs/
                                                    ├── 2026-12-11 1430 - Daily check - COMPLETED.md
                                                    └── 2026-12-12 0815 - Daily check - IN PROGRESS.md
```

On first sign-in the app creates the folder (default name `CCR Checklists`, in
the root of My Drive) with a README, default settings and an example template.
Each user signs in with their own Google account and therefore gets their own
folder and checklists.

### Template format

Create a `.md` or `.txt` file, or a Google Doc, in `Templates/`:

```markdown
# Daily check
Optional description shown when starting the checklist.

## Before starting
- Workspace is clean and tidy
- Safety equipment present (required)
  Indented lines under an item are shown as help text.

## Systems
- Power supply OK
```

| Markdown | Meaning |
| --- | --- |
| `# Title` | Checklist name (falls back to the file name) |
| text under the title | Description |
| `## Heading` | Starts a section |
| `- item`, `* item`, `1. item` | A checklist item (`- [ ] item` works too) |
| `(required)` in an item | Must be answered before the checklist can be finished |
| indented lines / `> quote` under an item | Details / help text for that item |

In a **Google Doc**, use *Heading 1* for the name, *Heading 2* for sections and
a bulleted list for items. The app reads Docs through Drive's Markdown export,
and they can only be edited in Google Docs, not in the app.

JSON templates are also accepted:
`{"title": "...", "sections": [{"title": "...", "items": ["a", {"text": "b", "required": true}]}]}`.

### Run files

Each run is one Markdown file, named
`YYYY-MM-DD HHMM - <name> - <IN PROGRESS|COMPLETED|ABORTED>.md` so the Drive
listing sorts by date and shows the status at a glance. The file contains:

1. a summary table (status, checklist, operator, start/finish time, progress),
2. the notes,
3. every item with its outcome, time, person and comment, for example
   `- [x] ❌ **FAILED** — Previous day's notes reviewed (2026-12-11 14:32, Alex)`,
4. a JSON block at the end that the app uses to reopen the run. **Don't edit
   below the marker line**: the app needs it.

A copy of the template is stored inside each run, so editing or deleting a
template never changes past runs.

### Settings (`settings.json`)

```json
{
  "appTitle": "CCR Checklists",
  "defaultOperator": "",
  "confirmFinishWithPending": true,
  "itemStatuses": [
    { "id": "done",    "label": "Done",    "icon": "✅", "color": "#1a7f37", "kind": "ok" },
    { "id": "failed",  "label": "Failed",  "icon": "❌", "color": "#cf222e", "kind": "problem" },
    { "id": "skipped", "label": "Skipped", "icon": "⏭️", "color": "#9a6700", "kind": "neutral" },
    { "id": "na",      "label": "N/A",     "icon": "➖", "color": "#57606a", "kind": "neutral" }
  ]
}
```

Edit the file in Drive or on the app's **Settings** page. `itemStatuses` are the
buttons shown for every item; `pending` is built in.

---

## Google Cloud setup (one time, about 10 minutes)

The app needs an OAuth **Client ID**. It never needs a client secret.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a
   project (or pick an existing one).
2. **Enable the Google Drive API:** *APIs & Services → Library → Google Drive
   API → Enable*.
3. **Configure the OAuth consent screen** (*Google Auth Platform → Branding /
   Audience / Data access*):
   - User type: **External** (or *Internal* for a Google Workspace organisation).
   - Add the scope `https://www.googleapis.com/auth/drive`.
   - While the app is in *Testing*, add every Google account that will use it
     under **Test users** (up to 100).
4. **Create the client:** *Clients → Create client → Web application*.
   - **Authorised JavaScript origins:** add every URL the app is served from,
     e.g. `http://localhost:5173` for development and
     `https://<user>.github.io` for GitHub Pages. Origins have no path.
   - Redirect URIs are **not** needed (the popup token flow is used).
5. Copy the Client ID (`…apps.googleusercontent.com`). Either:
   - put it in `.env.local` as `VITE_GOOGLE_CLIENT_ID=…` before building, or
   - paste it in the app's *Connection settings* on the sign-in page. It is
     then stored in that browser only.

> **Why the full `drive` scope?** The narrower `drive.file` scope only lets an
> app see files it created itself. Templates that you create or upload in Drive
> by hand would be invisible to the app. The app only reads and writes inside
> its own folder. Google treats `drive` as a *restricted* scope: in *Testing*
> mode it works for the listed test users. Publishing the app to the general
> public would require Google's verification.

---

## Development

```bash
npm install
cp .env.example .env.local   # optional: add VITE_GOOGLE_CLIENT_ID
npm run dev                  # http://localhost:5173
npm test                     # unit tests (formats, store, Drive backend against a fake Drive API)
npm run build                # static site in dist/
npm run preview              # serve the production build
```

**Demo mode:** the sign-in page has a *Try the demo* link that runs the whole
app with storage in `localStorage`, with no Google account needed. This is handy
for development and for trying the app out.

### Project layout

```
src/
  auth/googleAuth.ts        Google Identity Services token flow (browser only)
  storage/
    FileBackend.ts          minimal file-system interface
    DriveBackend.ts         Google Drive REST v3 implementation
    DemoBackend.ts          localStorage implementation (demo mode / tests)
    ChecklistStore.ts       app logic: folders, settings, templates, runs
    starterContent.ts       README / example template written on first use
  lib/
    types.ts                domain model + default settings
    templateFormat.ts       Markdown/JSON template parser
    runFormat.ts            run ⇄ human-readable Markdown file, file names, progress
    settings.ts             settings.json parsing with defaults
  pages/                    Landing, Home, Run, History, Templates, Template editor, Settings
```

## Deployment

The app is a static site. Any host works. Remember to add the host's origin
to the OAuth client's **Authorised JavaScript origins**.

- **GitHub Pages:** enable *Settings → Pages → Source: GitHub Actions*,
  optionally add a repository *variable* `GOOGLE_CLIENT_ID`, then run the
  **Deploy to GitHub Pages** workflow from the Actions tab. (Pages on a private
  repository needs a paid GitHub plan.)
- **Netlify / Cloudflare Pages / Vercel:** build command `npm run build`,
  output directory `dist`, environment variable `VITE_GOOGLE_CLIENT_ID`.
- **Anything else:** upload the contents of `dist/`. Asset paths are relative
  and routing uses `#/…` URLs, so no rewrite rules are needed.

## Notes & limitations

- Access tokens from Google last about an hour. When one expires the app asks
  you to reconnect. Unsaved changes stay on the page and are saved afterwards.
- The app works with one folder in the root of *My Drive*, found by name. Use
  a different folder name (sign-in page → *Connection settings*) to keep
  separate sets of checklists.
- If two people edit the *same* run at the same moment, the last save wins.
