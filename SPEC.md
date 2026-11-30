# Pelican Portal 2 — Spec

## Principles
1. Every screen answers one question. No section repeats another's job.
2. Every feature is visible where it's used, with a one-line "what this does" hint (dismissible), and listed in Settings > Features where it can be turned off.
3. Nothing is added to your list without you choosing it (study plans are offered, never forced).
4. Works offline from the last sync. Never blocks on the network.
5. Same components everywhere: one card, one list row, one sheet, one chip, one stat. Themes change how they look, not what they are.

## Architecture
- **App (PWA)**: static files on GitHub Pages. Installable, offline (service worker), own icon, colored status bar.
  Talks to the backend with `fetch` (POST text/plain JSON, no preflight).
- **Backend (Apps Script, one copy per student)**: runs as the student, deployed "Execute as me / Anyone",
  protected by a 32-char secret key generated at setup. Data lives in a "Pelican Portal Data" spreadsheet in their Drive.
- **Background jobs** (time triggers in the student's copy): hourly sync, nightly snapshot, Sunday recap email, reminder calendar upkeep.
- **Setup**: guided page. Copy template → authorize → deploy (screenshots) → paste URL into app → class setup wizard.

## Data (spreadsheet tabs; JSON cells where noted)
| Tab | Holds |
|---|---|
| Settings | key/value: profile, classes (JSON), scale, features, prefs |
| Tasks | overrides + custom tasks: id, source, class, label, due, time, folder, effort, notes, done, hidden, studyFor |
| Scores | manual scores for standards classes: class, assessment, date, skill, level/score, source id |
| History | daily snapshot: date, per-class %, letters, GPA |
| Feed | change log: time, type (grade/new/changed/missing), class, text, ref |
| Cache | last computed snapshot (JSON, chunked) for fast loads |

### Class config
```
{ id, courseId, name, short, color, include,
  type: 'weighted' | 'points' | 'standards' | 'letter',
  categories: [{ name, weight, match: { classroomCategory?, keywords?, minPoints? } }],
  summarize?: categoryName,           // collapse many small items into one row per term
  standards?: { preset: 'packer-spanish' | 'packer-bio' | 'average', skills: [...], levels: [[label, pct]] },
  terms?: [{ name, start, end, weight }],
  syllabus: 'auto' | docId | null,
  calendarMatch: [eventTitleSubstring],
  manualLetter?: 'A' }
```

### Task (what the app sees)
`{ id, source: classroom|syllabus|custom|study, cls, label, due, time, at, effort, mins, worth, notes, folder, link, done, turnedIn, missing, test: bool }`

## Grade engine
- weighted: per category earned/possible, renormalized over categories with data; terms combined by weight.
- points: earned/possible.
- standards: presets
  - packer-spanish: level→% map, skill averages, skills weighted equally.
  - packer-bio: mode per skill (ties → most recent), letter by count of 1s/2s/4s; % estimate from letter.
  - average: mean of levels as %.
- letter: manual letter, Classroom work listed with status.
- Scale: A 93 / A- 90 / B+ 87 / B 83 / B- 80 / C+ 77 / C 73 / C- 70 / D 60 / F (editable).
- GPA: 4.0 scale, current year + prior years (entered once).

## Sections (each has one job)
| Section | Question it answers | Contents |
|---|---|---|
| **Today** | What should I do now? | Plan for tonight (ranked), free periods today, tests coming up (radar), what changed since last open, missing work |
| **Calendar** | When is everything? | Week strip + month grid; due dates, tests, your class blocks from Google Calendar |
| **Grades** | Where do I stand? | Class list (grade, trend arrow) → class page: every assignment, categories, what-if, needed score |
| **Insights** | Where am I heading? | GPA + trends over time, projection, cushion above each cutoff, workload ahead, weekly recap |

Global: quick add (+), search (pull down / ⌘K), settings.

## Smart pieces
- **Priority score**: due soon > due tomorrow for a class you have tomorrow > high grade weight > effort. Shown as the order in Today, with the reason on each row ("Due 8 AM · Bio tomorrow").
- **Effort minutes**: Low 15 / Medium 40 / High 90 by default, editable per task; learned from your edits per class.
- **Free periods**: gaps ≥ 20 min between calendar class blocks during the school day; suggests tasks that fit.
- **Test radar**: tests from Classroom titles/descriptions, syllabus lines, calendar events. Countdown; 3 days out it offers a study plan (2–3 tasks spread before the test). Setting: Ask (default) / Never.
- **Projection**: recent average per category applied to posted-but-ungraded work.
- **What-if / needed score**: per class; pick an upcoming item, see grade at any score, and the score needed for each letter.
- **Feed**: new grade, grade change, new assignment, due date moved, now missing.
- **Reminders**: optional "Pelican Portal" Google Calendar with due items and test nudges, so the phone's calendar alerts fire. Optional Sunday recap email.
- **Quick add**: "bio lab thurs 3pm #lab big" → class, date, time, folder, effort.
- **Search**: tasks, assignments, grades, classes.

## Themes (personalities)
Each changes layout density, type, card style, nav style and motion; each exposes the same customization: accent, light/dark/auto, font, density, corner radius, background photo.
1. **Classic**: editorial Packer. Serif headings, photo header, hairline rules, calm motion.
2. **Glass**: translucent layered surfaces, floating tab bar, depth and blur, soft springs.
3. **Data**: dense, monospace numerals, tables over cards, minimal motion. Built for scanning.
4. **Bold**: big type, strong contrast blocks, chunky numbers, punchy but quick motion.
All four must pass contrast checks in light and dark.

## API (POST {key, fn, args})
`snapshot`, `sync`, `task.add`, `task.update`, `task.toggle`, `folder.toggle`, `score.set`, `score.delete`,
`study.accept`, `study.dismiss`, `settings.get`, `settings.save`, `setup.courses`, `setup.calendar`, `setup.syllabi`, `setup.finish`, `feed.seen`.

## Build order
1. Backend + data model (this step) with local tests.
2. Design system + 4 themes.
3. Today, Calendar, Grades, Insights.
4. Setup flow + migration of Russell's current data (Spanish levels, Bio scores, overrides, custom tasks, history).
5. Hosting on GitHub Pages, install, switch over.
