export const README_NAME = 'README.md';
export const SETTINGS_NAME = 'settings.json';

export const README_CONTENT = `# CCR Checklists — Google Drive folder

This folder is the complete "backend" of the CCR Checklists web app.
Everything the app knows is stored here as plain files, so you can always read
your checklists directly in Google Drive — even without the app.

## Folder layout

| Path | What it is |
| --- | --- |
| \`settings.json\` | App settings (title, item statuses, default operator). |
| \`Templates/\` | Your checklist definitions. One file per checklist. |
| \`Runs/\` | One file per checklist you started. The file name shows date, time, name and status. |

## Writing a checklist template

Create a file in \`Templates/\` — either a **Markdown file** (\`.md\` or \`.txt\`)
or a **Google Doc**. Use this layout:

\`\`\`
# Name of the checklist
Optional description.

## Section name
- First thing to check
- Second thing to check (required)
  Indented lines under an item are shown as extra help text.

## Another section
- ...
\`\`\`

* The first \`#\` heading is the checklist name.
* Every \`##\` heading starts a new section.
* Every bullet (\`-\`, \`*\` or \`1.\`) is one item to check.
* Add \`(required)\` to an item that must be answered before the checklist can be finished.

In a Google Doc, use "Heading 1" for the name, "Heading 2" for sections and a
bulleted list for the items.

## Reading a run

Each file in \`Runs/\` starts with a summary table (status, operator, start and
finish time, progress) followed by every item with its outcome, e.g.

    - [x] ✅ **DONE** — Check the oil level (2026-12-11 14:32, Alex)
      > 💬 Topped up 0.5 L

The JSON block at the bottom of a run file is used by the app to reopen the
run. You can ignore it when reading, but please don't edit it.

## settings.json

\`\`\`json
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
\`\`\`

\`kind\` is \`ok\`, \`problem\` or \`neutral\` and decides how an outcome is counted.
`;

export const EXAMPLE_TEMPLATE_NAME = 'Example - Daily check.md';

export const EXAMPLE_TEMPLATE = `# Daily check
Example checklist. Edit or delete this file in the Templates folder of your Google Drive, or create your own.

## Before starting
- Workspace is clean and tidy
- Safety equipment present and undamaged (required)
  Fire extinguisher, first-aid kit, emergency stop tested.
- Previous day's notes reviewed

## Systems
- Power supply OK (required)
- Network connection OK
- Backups completed overnight
  Check the backup report e-mail.

## Wrap-up
- Issues reported to the team
- Log book updated
`;
