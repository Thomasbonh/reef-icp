# Fixture provenance

Every file in `fixtures/real/` is a genuine laboratory report produced by the lab's own
report generator. Nothing here was written, mocked, or reconstructed from marketing
material. If a lab is missing from this file, that lab has no fixture and is therefore
not supported.

All files retrieved **2026-07-31**.

Two passes so far:

- **Pass 1** — published lab PDFs. Result: 11 ATI, 2 Oceamo, 1 Fauna Marin.
- **Pass 2** — ATI's officially published "public tanks". Result: 22 real analyses with
  RO/DI sections, out-of-range values and English labels — but served as **web pages, not
  PDFs**. See `real/ati-web/README.md`.

Alongside each report there is a `.txt` holding the raw text extracted with `unpdf`
(pdf.js), merged across pages. The `.txt` is a snapshot of extraction quality, not a
parser output — it is committed so that a change in extraction behaviour is visible in
a diff. **The account holder's name is redacted in every `.txt`.**

**Only two source PDFs are committed** (`ati-nsw-charge-208`,
`ati-absolute-ocean-charge-5`): the two that `src/lib/sources/pdf.test.ts` reads to prove
that extraction still matches the committed text. The other reports are present as their
redacted `.txt` only. Redistributing a lab's PDFs wholesale is not ours to do, even when
the lab published them itself — every original URL is listed below, so any of them can be
fetched again.

---

## ATI — 11 real reports

**Nature of the documents.** ATI publishes the lab report for each production batch of
its natural-seawater products (`Absolute Ocean`, `NSW`) as a downloadable PDF on its
German site. These are not brochures: they are ordinary customer reports emitted by
`lab.atiaquaristik.com`, with an aquarium name, a volume, an analysis ID, dosing
recommendations, and the same section layout a hobbyist receives. The sample happens to
be a bottle of seawater rather than someone's tank.

**Retrieval.** The `atiaquaristik.com` host returns 403 to non-browser clients, so each
file was fetched from the Wayback Machine snapshot of its original URL
(`https://web.archive.org/web/2020id_/<original url>`). Original URLs are listed below
and follow the pattern
`https://atiaquaristik.com/de/wp-content/uploads/2089/03/<name>.pdf`.

Two distinct report generations are present. This matters: they are effectively two
different formats from one lab, and the parser has to handle both.

### Generation A — table layout, 4 pages (2017 – 2022)

Columns `Wert / Ang.Idealwert / Differenz / Status`. Below-detection marker is `n.n`
(**no trailing dot**). Header carries `Benutzer`, `Aquarium ID`, `Datum`, `Analyse ID`.

| File | Original URL (basename) | Report date |
| --- | --- | --- |
| `real/ati/ati-absolute-ocean-charge-2.pdf` | `Absolute-Ocean-Charge-2.pdf` | 23.12.2017 |
| `real/ati/ati-absolute-ocean-charge-3.pdf` | `Absolute-Ocean-Charge-3.pdf` | 30.01.2019 |
| `real/ati/ati-absolute-ocean-charge-4.pdf` | `Absolute-Ocean-Charge-4.pdf` | 19.02.2019 |
| `real/ati/ati-absolute-ocean-charge-5.pdf` | `Absolute-Ocean-Charge-5.pdf` | 17.04.2019 |
| `real/ati/ati-nsw-charge-145.pdf` | `NSW-Charge-145.pdf` | 28.05.2019 |
| `real/ati/ati-nsw-charge-146.pdf` | `NSW-Charge-146.pdf` | 01.07.2019 |
| `real/ati/ati-nsw-charge-182.pdf` | `NSW-Charge-182.pdf` | 03.12.2021 |
| `real/ati/ati-nsw-charge-190.pdf` | `NSW-Charge-190.pdf` | 30.08.2022 |

### Generation B — card layout, 5 pages (2024 – 2025)

One card per element: symbol, German name, measured value + unit, `Idealwert:` line,
verdict word (`TOP`, `WENIG`, `ERHÖHT`, `ZU WENIG`), band word (`Naturnah`, `Achtung`,
`Kritisch`). Below-detection / not-measured marker is `---`. Header carries `Aquarium`,
`Netto-Volumen`, `Barcode (ID: …)`, and three dates (`Erstellt`, `Im Labor angekommen`,
`Ausgewertet`). Adds a 0–100 quality score per section.

| File | Original URL (basename) | Report date |
| --- | --- | --- |
| `real/ati/ati-nsw-charge-199.pdf` | `NSW-Charge-199.pdf` | 25.03.2024 |
| `real/ati/ati-nsw-charge-204.pdf` | `NSW-Charge-204.pdf` | 27.08.2024 |
| `real/ati/ati-nsw-charge-208.pdf` | `NSW-Charge-208.pdf` | 31.03.2025 |

**Language.** German only. ATI North America uses the same generator; an English
report has not been located.

**Extraction quality.** Excellent. Text comes out in reading order, one token per line,
no column interleaving. Both generations are parseable from plain text.

**Known gap.** None of these eleven contains an RO/DI (`Osmosewasser`) result set,
because the sample is bottled seawater. See "Gaps" below.

⚠️ **Personal names.** The eight generation-A files carry a `Benutzer:` line with the
account holder's name (two distinct names, both ATI staff accounts, on documents ATI
itself published).

**Decided on 3 December 2026, when the repository was made public:** the name is redacted
in every committed `.txt` (`Benutzer: [redacted]`), and the one PDF that still carried it
in the clear — `real/ati/ati-absolute-ocean-charge-5.pdf` — is **not redistributed**. It is
in `.gitignore`; download it from the source URL above if you need it. The PDF that remains
committed, `real/ati/ati-nsw-charge-208.pdf`, is a generation-B report and carries no
`Benutzer:` line at all (checked by extracting its text, not assumed).

ATI publishing a document does not give this repository a reason to republish someone's
name with it.

---

## ATI — 22 real analyses served as web pages

**Not PDFs.** Full explanation and usage rules in
[`real/ati-web/README.md`](real/ati-web/README.md).

**Source.** <https://atinorthamerica.com/water-care/labs/> links three "public tanks" as
demonstration data:

| Timeline | Tank | Analyses captured |
| --- | --- | --- |
| `https://lab.atiaquaristik.com/timeline/54907` | ATI North America Office Tank – 120 Gallons | 20 (2025-05-23 → 2026-07-21) |
| `https://lab.atiaquaristik.com/timeline/6976` | Cubicus | 1 (2018-02-14) |
| `https://lab.atiaquaristik.com/timeline/231` | *(tank name redacted)* | 1 (2018-02-16) |

Each analysis lives at `https://lab.atiaquaristik.com/publicAnalysis/<id>`; every id was
read off a link on those pages. **No share hash was guessed, incremented or enumerated.**

**Delivery format.** The public analysis is a web page only — there is no download or
export control on it. The portal does build a PDF, but entirely client-side
(`js/services/pdfdata.js` + `html2canvas` + a file-saver), and only in the authenticated
view. So the PDF and the web page are two renderings of one JSON model, and the PDF is
reachable only by the account owner.

**What the answers to the five questions are, for every one of the 22:**

| Question | Answer |
| --- | --- |
| Language of the labels | Server-side, selectable: de / en / fr / es / it / cn. Captured in **English**. es, it and cn fall back to the English strings in ATI's own data; only de and fr are genuinely translated. |
| Units | `mg/l`, `µg/l`, `°dKH`, `PSU`. **No ppm, ppb or ppt anywhere** — including on ATI North America's own tank. |
| RO/DI section | **Yes** on all 20 North America analyses (ATI's `childAnalysis`, `type: 3`, with its own element rows). Absent on the two 2018 tanks. |
| Below-detection marker | Web UI prints `Not detectable` / `Indétectable`; the underlying value is an empty string, and the template also supports a `< <limit> <unit>` form. In the PDFs the same state prints as `---` (2024 format) or `n.n` (2019 format). |
| PDF export offered? | **Not on the public page.** Generated client-side for the logged-in owner only. |

**What they contain that the PDFs do not:** 4 to 12 out-of-range parameters per analysis
(the batch certificates are near-ideal by construction), a real RO/DI set, measured
salinity between 33.3 and 36.2 PSU, and ATI's per-element detection limits.

`_element-catalogue.json` is the derived table of ATI's 50 parameters — symbol, group,
unit, detection limit for sample and for RO/DI, and the label in all six languages. It is
the sourced seed for the canonical registry and its aliases.

---

## Oceamo — 1 real report

| File | Source URL | Date | Notes |
| --- | --- | --- | --- |
| `real/oceamo/oceamo-icpms-pielach-freshwater.pdf` | `https://oceamo.com/wp-content/uploads/ICP_MS_Susswasser_Pielach.pdf` | analysis 23.07.2022 | Published by Oceamo on its own site. **ICP-MS report — but of a freshwater river sample** (`Beckentyp: Pielach`), not a reef tank. German. |

**Extraction quality.** Excellent — `Parameter / Messwert / Idealwert / Bewertung` rows
come out cleanly.

**Removed.** A second genuine Oceamo report — an English Organo-MS report, self-published
by its customer on their own company website — was retrieved in pass 1 and **deleted in
pass 2**: it carried that customer's name and customer ID on page 1. Neither the file nor
its source URL is recorded here. It is still reachable in the pass-1 commit history —
rewrite history before publishing if that matters.

**Decimal separator.** The German report writes decimals with a comma (`71,8`). The
deleted English report from the same generator wrote them with a point (`0.067`), so
Oceamo's separator follows the report language. That observation stands, but there is no
longer a committed fixture for the English side.

**Gap.** No real Oceamo **seawater ICP-MS** report was found. The remaining file proves
the header grammar and the row grammar, but not the seawater element list or its
section headings. Oceamo is therefore *not* a supported lab yet.

---

## Fauna Marin — 1 real report

| File | Source URL | Date |
| --- | --- | --- |
| `real/faunamarin/faunamarin-analysis-120-salt.pdf` | `https://www.faunamarin.de/wp-content/uploads/2020/03/analysis-637177868077305753.pdf` | 04.03.2020 |

Genuine Fauna Marin report (`Probenart: Meerwasser`, `Entnahmestelle: Fauna Marin Salz`,
links back to `lab.faunamarin.de/de/home/analysis/120`), published on faunamarin.de.

**Extraction quality — bad.** The layout is multi-column and pdf.js emits it in visual
band order, so every measured value appears in one block and every element label in a
later block. `Chlorid`, its value `19222`, and its reference range end up dozens of lines
apart. Plain-text parsing of this file cannot be made safe; it would need
coordinate-based extraction (`getTextContent()` item transforms, which pdf.js exposes
and `unpdf` passes through — so still Node, no Python needed).

Other real details visible in this one file, for later:
- mixed separators inside a single line: `51,7 - 53.0 - 54,5`
- `n.n.` (with dot) for below detection, `n.g.` for not measured
- unresolved template placeholders in the vendor's own output: `#p%#`, `#nitrat%#`
- a documented `> 24` convention meaning "above the calibrated range"

Fauna Marin also publishes per-batch salt certificates under
`https://www.faunamarin.de/wp-content/uploads/YYYY/MM/Professional-Sea-Salz-*.pdf`
(hundreds of them). They were checked and **rejected**: they are scans with no text
layer at all (2 characters extracted from 2 pages). They would need OCR.

---

## Reference documents — listed, not committed

Published lab documentation used for units, terminology and threshold sourcing. **No
parser may be written against these**, and they contain no measurements from a real
sample, so they are cited by URL rather than redistributed here: they are the vendors'
own commercial documents, and this repository is public.

Download them into `fixtures/reference/` (git-ignored) if you need them while working.

| File | Source |
| --- | --- |
| `ati-labs-sampling-instructions-us.pdf` | `https://www.atinorthamerica.com/wp-content/uploads/2022/04/ATI-Labs-Instructions-US-VERSION.pdf` |
| `ati-na-quick-reference-water-parameters-2021.pdf` | `https://www.atinorthamerica.com/wp-content/uploads/2021/07/2021-ATI-Quick-Reference-Water-Parameters.pdf` (via Wayback) |
| `oceamo-sampling-icpms-en.pdf` | `https://oceamo.com/wp-content/uploads/240515_ICPMS_EN.pdf` |
| `oceamo-sampling-classic-seawater-en.pdf` | `https://oceamo.com/wp-content/uploads/240515_MeerwasserClassic_EN.pdf` |
| `oceamo-sampling-source-water-en.pdf` | `https://oceamo.com/wp-content/uploads/240515_Ausgangswasser_EN.pdf` |
| `oceamo-sampling-organoms-en.pdf` | `https://oceamo.com/wp-content/uploads/20250516_OrganoMS_EN.pdf` |
| `triton-method-full-manual.pdf` | `https://www.triton.de/fileadmin/user_upload/triton/documents/triton_method/TRITON - Products - Document - TRITON Method - Full Manual.pdf` |
| `triton-tech-paper-ratios-1.2.pdf` | `https://www.triton.de/fileadmin/user_upload/triton/documents/tests/Triton Tech Paper - TRITON Ratios 1.2.pdf` |

---

## Labs with no fixture — not supported

### Triton
No real report found. Triton delivers results through a web portal
(`triton.de` account, shareable result URL); there is no publicly published PDF report.
Searched: triton.de live site and its full Wayback PDF inventory (28 files, all manuals,
price lists, T&Cs and leftovers from the domain's previous owner — a bathroom-fittings
company); the TRITON Method full manual and the Ratios tech paper (both downloaded —
neither contains a single measured value); nine European salt manufacturers' sites for
published Triton certificates of their own products. Two dead ATI-hosted URLs named
`tritonanalyse104.pdf` and `triton 11.11.2014.pdf` exist in the Wayback index but were
already 404 when crawled in 2016, so no content survives.

### ICP-Analysis.com
No real report found. `icp-analysis.com` does not resolve to a reachable site and has
zero PDFs in the Wayback index. Results are delivered through an online dashboard.

### Reef Labs
No real report found. `reef-labs.com` has zero PDFs in the Wayback index. Their own blog
posts "How to read the results of your ICP-OES water test" and "Download feature: richly
formatted report and unformatted raw data" describe the PDF but do not attach an example.

---

## Sources deliberately not used

- **Forums** (Reef2Reef, Humble.Fish, Cap Récifal, Récifal France, Ultimate Reef,
  nanoriffe.de). Search results surfaced report attachments on several of these; none
  were fetched.
- **PDFs posted by individuals asking for help.** Not published for reuse.
- **Share-link address space.** `lab.atiaquaristik.com` exposes a per-analysis `hash`
  used for `share/<hash>` URLs. Only ids published by ATI were opened. No hash was
  guessed, incremented, or derived from another.
- Nothing was fetched that required defeating a bot check, a login, or a CAPTCHA.
  DuckDuckGo started returning a CAPTCHA partway through pass 1; that engine was
  abandoned rather than worked around. `atinorthamerica.com` and `atiaquaristik.com`
  return 403 to script clients; those files were taken from the Wayback Machine instead
  of being forced.

---

## Gaps to close before the corresponding feature is trustworthy

1. **An ATI *PDF* containing both a tank and an RO/DI result set** (trap #4). Pass 2
   proved the RO/DI set exists and captured 20 of them, but only as web pages. No PDF
   fixture has one. The PDF generator does emit it (`childResults` in `pdfdata.js`), so
   the section exists in customer PDFs — its text layout is simply unknown. Until a real
   PDF shows up, do not write the splitting logic for the PDF path.
2. **An English-language ATI *PDF*.** All eleven PDFs are German. English labels are now
   known from `real/ati-web/_element-catalogue.json`, but how they wrap and order on an
   English PDF page is not.
3. **A real Oceamo seawater ICP-MS report.** Needed before Oceamo is claimed.
4. **A Fauna Marin report parsed from coordinates**, not from plain text.
5. **The same water sample across several labs.** The Reef Builders / Sanjay Joshi
   comparison articles publish the numbers as article tables and images — useful to
   sanity-check cross-lab normalisation later, but they are not report files and cannot
   be fixtures.

The cheapest way to close 1 and 2 at once: one ATI Pro or Ultimate kit run on your own
tank, with the portal set to English, and the PDF downloaded from the account view.
