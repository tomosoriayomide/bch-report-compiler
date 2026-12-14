# BCH Report Compiler

A client-side web application for Beyond Campus Hub (BCH) executives and chapter heads. It turns executive growth reports copied from WhatsApp into one accurate, professional consolidated chapter report — without a backend or an internet connection.

## Overview

Chapter heads receive daily channel growth reports from executives over WhatsApp. This tool automates the repetitive part of that work:

1. Paste a report copied from WhatsApp.
2. Review and correct the extracted information.
3. Add as many reports as needed to one compilation session.
4. See combined statistics update immediately.
5. Generate, edit, copy and download a consolidated Word report.

All extraction, calculation and document generation happens in the browser. No report text is uploaded anywhere.

## Features

- **Dashboard** with real figures from the active compilation: reports submitted, total new followers, achieved / in-progress / not-achieved counts and target achievement rate.
- **New Compilation workspace** with chapter and date selection, paste area, extraction review, inline editing, validation warnings and duplicate detection.
- **Robust extraction** tolerant of whitespace, capitalization, numbering, punctuation, curly apostrophes and WhatsApp bullet formatting. It finds chapter, date, follower count (including explanations after the number), target status, outreach methods, challenges and remarks.
- **Data integrity checks**: missing or ambiguous follower counts and statuses are flagged; ambiguous reports cannot be added until corrected; reports from different chapters or dates cannot be mixed; duplicate submissions are blocked.
- **Submitted Reports register** with search, filters (date, chapter, status), view, edit and delete with confirmation.
- **Chapter Statistics** with cards and clean CSS bar charts for target outcomes and outreach method usage.
- **Consolidated report preview** that is fully editable, with factual auto-generated conclusion.
- **Copy as text** using the Clipboard API with a `document.execCommand` fallback.
- **Word export** using the `docx` browser library from a CDN, with a self-contained OOXML/.docx generator that takes over automatically if the CDN is unavailable.
- **Generated Reports history** — save, reopen, copy, re-download and delete past reports.
- **Settings** — organization name, default chapter, preferred date format and guarded data clearing.
- **Responsive layout** with a collapsible sidebar for tablet and mobile.
- **Safe rendering** — all pasted text is treated as untrusted plain text and escaped before display; no `eval()` is used.

## How to run locally

No build step or installation is required.

**Option 1 — open the file directly**

```bash
cd /home/devlite/Documents/Projects/bch-report-compiler && google-chrome index.html
```

**Option 2 — serve locally (recommended)**

```bash
cd /home/devlite/Documents/Projects/bch-report-compiler && python3 -m http.server 8000
```

Then open <http://localhost:8000> in a browser.

External CDN scripts (Lucide icons and the `docx` library) are optional enhancements. The app remains functional without them: icons fall back to inline SVGs and Word export falls back to the built-in DOCX writer.

## How to use the report compiler

1. Open **Dashboard** and click **Start new compilation**.
2. In **New Compilation**, confirm the chapter and reporting date (or let the first report set them), then paste an executive's WhatsApp report into the text area.
3. Click **Extract report**. Check the review panel, correct anything flagged using **Edit information**, then click **Confirm and add report**.
4. Repeat for every executive. Duplicate submissions and reports with a different chapter or date are blocked and explained.
5. Use **Submitted Reports** to search, view, edit or remove reports. **Chapter Statistics** shows the live totals.
6. Click **Generate final report**, review/edit the consolidated text, then **Copy as text**, **Download Word document** and **Save to generated reports**.
7. Reopen or re-export saved documents from **Generated Reports**.

### Extraction rules

- Total new followers = sum of the numeric follower counts in all valid reports. Explanations after a number (e.g. `15 still adding waiting for approval`) do not discard the number.
- Target achieved = only reports explicitly marked "Yes" / "Target achieved".
- Target in progress = reports marked "Target in progress" / equivalent.
- Not achieved = reports explicitly marked "No" / "Not achieved" / equivalent.
- Missing statuses are never treated as achieved. Missing follower counts are never treated as zero.
- Achievement rate = achieved ÷ total submitted × 100.
- Outreach methods are combined across reports and de-duplicated.
- Challenges and remarks are combined across reports; if nothing meaningful was reported, the consolidated report says "Nil reported".

## Data storage and limitations

- Data is stored in browser `localStorage` under the key `bch-report-compiler.v1`. It is specific to the browser and device used — it does not sync across devices or browsers.
- Storage is limited (typically around 5 MB). If storage is unavailable or full, the app shows a banner and keeps working in memory for the current session; copy or download important reports before closing the tab.
- Clearing site data, using private/incognito mode, or changing browser profiles removes saved reports.
- This is a single-user tool. There is no authentication, no server and no collaboration between devices.

## Project structure

```
bch-report-compiler/
├── index.html   # App shell and CDN script tags
├── style.css    # Dashboard styling and responsive layout
├── script.js    # Extraction, calculations, views, persistence and export
└── README.md    # This guide
```
