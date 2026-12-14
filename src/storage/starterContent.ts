export const README_NAME = 'README.md';
export const SETTINGS_NAME = 'settings.json';

export const README_CONTENT = `# CCR Checklists — Google Drive folder

This folder is the complete "backend" of the CCR Checklists web app.
Everything the app knows is stored here as plain files, so you can always read
your checklist history directly in Google Drive — even without the app.

## Folder layout

| Path | What it is |
| --- | --- |
| \`settings.json\` | Your settings: enabled rebreathers, cell deviation threshold, theme, diver name. |
| \`Checklists/\` | Checklist definitions — one \`.json\` file per rebreather checklist. |
| \`Setups/\` | One file per gear configuration: where your lead goes, how much, and a history of every lead change and logged dive. |
| \`Sessions/\` | One file per checklist you started. The file name shows date, time, checklist and status (ONGOING / COMPLETED / ABANDONED). |
| \`Photos/\` | Optional photos of your dive computer taken during a checklist (millivolts, before / after photos of the negative and positive check). The file name shows the session, the step and the time it was taken. |

## Reading a session

Each file in \`Sessions/\` starts with a summary table (status, rebreather,
mode, diver, start and completion time, progress) followed by every check with
the exact time it was confirmed, recorded cell millivolts, the calculated
linearity worksheet, any notes and the names of the photos taken for that
step.

The JSON block at the bottom of a session file is used by the app to reopen
the session. You can ignore it when reading, but please don't edit it.

## Writing your own checklist

Use the checklist editor in the app, or write a \`.json\` file and add it with
the **Import** button on the app's Checklists page.

The app only has access to files it created itself (Google's \`drive.file\`
permission). It can't see files you upload or create directly in this folder
in Drive; use the **Import** button instead. You *can* open and edit the files
the app created (such as the checklist \`.json\` files or \`settings.json\`)
directly in Drive, and the app will pick up the changes.

Example:

\`\`\`json
{
  "id": "my-rebreather-pre-dive",
  "name": "My rebreather pre-dive",
  "rebreather": "My rebreather",
  "version": "1",
  "description": "Pre-dive checks for my unit",
  "author": "Me",
  "items": [
    {
      "id": "battery",
      "title": "Check battery voltage",
      "detail": "Voltage must be above 1.25 V",
      "criticality": "critical",
      "expectedAction": "Replace the battery if it is low.",
      "notesEnabled": true
    },
    {
      "id": "air-mv",
      "title": "Note millivolts in air",
      "detail": "Write down the millivolts for all cells",
      "criticality": "critical",
      "cellCalibration": { "enabled": true, "cellCount": 3, "groupId": "cells", "phase": "air" }
    },
    {
      "id": "o2-mv",
      "title": "Flush with oxygen, note millivolts",
      "detail": "",
      "criticality": "critical",
      "cellCalibration": { "enabled": true, "cellCount": 3, "groupId": "cells", "phase": "oxygen" }
    },
    {
      "id": "linearity",
      "title": "Verify cell linearity",
      "detail": "",
      "criticality": "critical",
      "linearityCheck": { "enabled": true, "cellCount": 3, "groupId": "cells" }
    },
    {
      "id": "o2-pressure",
      "title": "Oxygen pressure",
      "detail": "",
      "criticality": "standard",
      "input": { "type": "number", "label": "Oxygen pressure", "unit": "bar",
                 "validationRules": [{ "type": "min", "value": 50, "message": "Pressure looks low." }] }
    }
  ]
}
\`\`\`

* \`criticality\`: \`standard\` or \`critical\` (kept for the native app; not shown here).
* \`cellCalibration\`: records cell millivolts (\`phase\`: \`air\`, \`oxygen\` or \`both\`; 3–5 cells).
* \`linearityCheck\`: compares the air and oxygen millivolts of the same \`groupId\`
  (expected oxygen mV = air mV ÷ 0.21) and warns when a cell deviates more than
  the threshold in settings (default 5%).
* \`photoPair\`: optional \`{ "enabled": true, "waitMinutes": 2 }\` to offer a
  before photo and a second photo a few minutes later (for example for a
  negative or positive check).
* \`input\`: optional value to record (\`number\`, \`text\` or \`choice\` with \`options\`).

## Safety

The user is always responsible for their own rebreather setup and safety
checks. This application is a support tool only and does not guarantee
correctness or safety. Always follow manufacturer procedures and certified
training practices.
`;
