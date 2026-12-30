# Newspaper Reader

Open any newspaper PDF, click a story, and read it in large, clear text or as a photo of the printed story.
It also reads papers that were saved as page photos, and joins stories that continue on another page.

**[Download the Windows installer](https://github.com/nagendra333333/newspaper-reader/releases/latest/download/Newspaper-Reader-Setup.exe)**
(Windows 10 or 11, 64-bit). Windows may say "Windows protected your PC", because the app isn't signed: click **More info**, then **Run anyway**.

PDFs are never uploaded. The app only uses the internet when you press **Check for updates**.

## Changing the app

1. Change the files in `web/` (the reader) or `windows-app/` (the Windows program).
2. Commit with a short message in plain words. **The message is what people see under "What changed"** in the update window.
3. Push to `main`.

GitHub then builds the installer, installs it on a Windows computer, checks that it can read `tests/sample.pdf`, and releases it with the next version number.
If a step fails, nothing is released and the installed app stays as it is. Progress is on the **Actions** tab and takes about 10 minutes.

## What is where

| Folder | What it holds |
|---|---|
| `web/` | The reader. `index.html` is the page and its design, `app.js` the buttons and popup, `core.js` finds the stories, `scan.js` and `ocr.js` read page photos |
| `windows-app/` | The Windows program (Rust), the update button (`page/update.js`, `app/src/update.rs`) and the installer (`installer.nsi`) |
| `tests/` | An invented newspaper and the Windows test |
| `.github/workflows/` | The build, test and release steps |

The request copied by **Copy for AI Summary** is in `web/app.js`, under `const ASK`.
The first two parts of the version number are in `windows-app/VERSION`; GitHub adds the third.

Free, open-source parts and their licences are listed in `windows-app/licences/`.
