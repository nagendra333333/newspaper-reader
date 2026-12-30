# Newspaper Reader

Open any newspaper PDF, tap or click a story, and read it in large, clear text or as a photo of the printed story. For Windows and Android.

**[Download the Android app](https://github.com/nagendra333333/newspaper-reader/releases/latest/download/Newspaper-Reader.apk)**
(Android 10 or newer). Open the file on your phone and choose **Install**. The first time, Android asks you to allow installing from your browser or Files app.

**[Download the Windows installer](https://github.com/nagendra333333/newspaper-reader/releases/latest/download/Newspaper-Reader-Setup.exe)**
(Windows 10 or 11, 64-bit). Windows may say "Windows protected your PC", because the app isn't signed: click **More info**, then **Run anyway**.
If you already have the app, press **Check for updates** instead.

## On a phone

The Android app has the same reader, laid out for a hand:

- **The bar at the bottom:** Papers, Read, Search, Saved and More. **Read** shows a page as a list of **Stories**, as the printed **Page**, or as one long **Reader** text.
- **Tap a story** and it fills the screen. Listen, Bookmark and Copy for AI Summary are under your thumb; the ⋮ button has the rest.
- **Press and hold a word** for **Meaning**, **Copy**, **Share** and the highlight colours. Tap a highlight to change or remove it.
- **Swipe sideways** for the next story or page. **Spread two fingers**, or tap twice, to zoom a page or a photo.
- **Share a PDF to the app** from WhatsApp, Gmail, Telegram or Files, or choose it there with "Open with".
- **Send to an app:** the arrow beside Copy for AI Summary sends the story straight to ChatGPT, Claude, Gemini or another app.
- **Listen with the screen off.** Pause and skip from the notification, the lock screen or your headphones.
- Dark mode, large system text, landscape and tablets are supported, and Back always closes the last thing you opened.
- To spare the battery, a paper made of page photos is read only around the page you are on. Change this under **More**, **Read ahead**.

Not on the phone: AI on this computer, and keyboard shortcuts. To bring your bookmarks, highlights and clippings from the computer, use **Export a backup** there and **Import a backup** on the phone.

## Features

### Reading
- **Click a story** to open it in a popup, as **Text** or as a **Photo** of the printed story.
- **Reader view:** the whole page as one clean column. Switch between **Page** and **Reader** at the top.
- **Text settings:** size, line spacing, column width, font and thickness, with White, Warm, Sepia and Dark backgrounds.
- **Select area:** drag over any part of a page to open just that part.
- **Stories that continue on another page** are joined into one. If the app misses one, use **Link continuation** and click the rest. **Unlink** undoes a wrong join.
- **Dictionary:** select a word in a story, right-click it and choose **Meaning**. You get the meaning in English, and in Tamil, Hindi, Telugu, Malayalam, Bengali, Marathi or Urdu if you choose one. **Hear it** says the word, **Slowly** says it slowly. It knows word forms (rose, from rise), phrases (repo rate) and the short forms of business pages (SEBI, IPO, NPA). It is built in, so it needs no internet.
- **Listen:** reads the story aloud and marks the sentence. Pause, skip a sentence, and change the speed or voice.
- **Recent papers** open from the start page. The last 5 PDFs are kept (you can change this).

### Finding things
- **Pages:** small pictures of every page with a section name (Front, Editorial, Business, Sports, Classifieds, News) and the number of unread stories. Filter by section, or show **Unread only**.
- **Search** every paper you have opened, for a name, topic or company. Use quotes for an exact phrase.
- **Follow column:** follow a writer or a regular corner. Each new edition of that paper lists it at the top of the Stories panel.
- **Compare editions:** shows subjects that are in both papers and what your followed columns say in each.

### Working with a story
- **Copy for AI Summary:** copies the story, or its photo, with a ready request to paste into any AI tool.
- **AI requests:** Summary, 3-bullet brief, Fact-check claims, Explain jargon and Exam notes. Edit them or add your own in the app.
- **AI on this computer** (optional): if you run a local model, for example with Ollama or LM Studio, **Summarise here** writes the summary inside the app. Only addresses on your own computer are accepted.
- **Highlight:** select text in a story, right-click it and pick a colour. Highlights stay with the story and are listed under **Saved**.
- **Bookmarks.**
- **Clippings** with your own tags and notes, also saved as Markdown, web page or picture files in `Documents\Newspaper Clippings`.
- **Source stamp:** everything you copy, clip or export ends with the file name, date, page number and whether it was read from the PDF's text or from a page photo.

### Fixing what the app gets wrong
- **Edit stories:** resize, merge, split or remove story boxes, or draw one over a story that was missed. Corrections are kept for each paper.
- **Unsure words** in papers saved as page photos are lightly tinted. Words without a tint can still be wrong, so check important numbers.
- **Clean up and read this page again:** straightens a crooked page, evens out grey paper and ignores the margins. The new reading is used only if it is clearer.
- **More languages** for page photos: Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia, each a small download that is then kept.

### On your computer
- **Background reading:** the rest of the paper is read while you read. Pause it, or limit it to nearby pages on a slow computer.
- **Storage and backup:** see how much space is used, clear the OCR cache, and export or import bookmarks, highlights, clippings, columns, AI requests and corrections.
- **Check for updates** installs the newest version from here.

### Keyboard

| Key | What it does |
|---|---|
| `J` / `K` | Next or previous story |
| `←` / `→` | Previous or next story in the popup, previous or next page outside it |
| `Enter` | Open the marked story |
| `Space` | Scroll down (`Shift`+`Space` up) |
| `P` | Photo or Text in the popup, Page or Reader outside it |
| `B` | Bookmark the story |
| `C` | Copy for AI |
| `L` | Listen, or stop listening |
| `+` / `−` | Bigger or smaller |
| `D` | Dictionary panel, outside the popup |
| `/` | Search |
| `?` | Show this list |

## Privacy

PDFs are never uploaded. The app uses the internet only when you press **Check for updates** or download a language.
Papers, search text, bookmarks and settings are kept in `%LOCALAPPDATA%\NewspaperReader` on Windows, and in the app's own space on Android.

## Changing the app

1. Change the files in `web/` (the reader, used by both apps), `windows-app/` (the Windows program) or `android/` (the Android program and the phone's layout).
2. Commit with a short message in plain words. **The message is what people see under "What changed"** in the update window.
3. Push to `main`.

GitHub then builds both apps, tries the features on a Windows computer and on an Android phone emulator with `tests/sample.pdf`, and releases both with the next version number.
If a step fails, nothing is released and the installed apps stay as they are. Progress is on the **Actions** tab and takes about 10 minutes.

## What is where

| Place | What it holds |
|---|---|
| `web/index.html` | The page and its design |
| `web/app.js` | Opening papers, showing pages and stories, text settings, keys |
| `web/edit.js` | The story-box editor and Link continuation |
| `web/study.js` | AI requests, clippings, bookmarks, reading aloud |
| `web/dictionary.js`, `web/words.js` | The dictionary: the meaning card, and finding a word |
| `web/dict-*.txt` | The dictionaries themselves, made by `dictionary/build.py` |
| `web/select.js` | The right-click menu for selected text: Meaning, Copy, Highlight |
| `web/panels.js` | Pages, search, saved things, followed columns, comparing, settings, storage |
| `web/base.js` | Small helpers and storage |
| `web/core.js` | Finds the stories on a page |
| `web/scan.js`, `web/ocr.js` | Read page photos and clean them up |
| `windows-app/app/src/` | The Windows program (Rust): updates, clipping files, languages, local AI |
| `windows-app/installer.nsi` | The installer |
| `android/src/reader/` | The Android program (Java): the window, voices, lock-screen buttons, saving, sharing, updates |
| `android/page/` | The phone's layout and its link to the program |
| `tests/` | An invented newspaper, the Windows test and the Android test |
| `.github/workflows/` | The build, test and release steps |

The first two parts of the version number are in `windows-app/VERSION`; GitHub adds the third.

Free, open-source parts and their licences are listed in `windows-app/licences/`. The dictionaries and their licences are described in [`dictionary/README.md`](dictionary/README.md).
