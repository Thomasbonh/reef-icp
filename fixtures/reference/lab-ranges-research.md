# Published reference ranges — research log

How each laboratory's published figures were found, and what state each one is in.
Recorded values live in `src/lib/data/lab-ranges.json`; this file is the trail behind them.

**Rule:** a figure enters `lab-ranges.json` only when it has been read directly from the
source page — not through a summarising fetch — with its URL, its retrieval date and the
sentence it came from. A laboratory with no source stays in `absentLabs`.

---

## ATI — recorded

50 parameters, from the element definitions embedded in ATI's own public analysis pages.
See `fixtures/PROVENANCE.md`. Identical across all 22 captures.

---

## Triton — recorded, partial

Read directly 2026-08-02 from the saved HTML of both pages.

| Source | What it gives |
| --- | --- |
| <https://www.triton.de/en/faq> | recommended ranges for a tank: Ca 420–480 ppm, Alk 7.0–9.0 dKH, Mg 1320–1370 ppm; a 7–8 dKH method target; natural seawater alkalinity ~6.7 dKH |
| <https://www.triton.de/en/products/supplements> | Triton's **stated natural seawater** concentrations for 11 elements, plus an iron ceiling |

### The calcium "contradiction" was not one

The previous note in this file flagged Ca 420–480 against Ca 420–440 as two conflicting
figures from the same laboratory. **Reading the pages directly showed they are two
different quantities**: the FAQ publishes a *recommended range for an aquarium*, the
supplements page publishes *Triton's statement of what natural seawater contains*. A
laboratory can hold both without contradicting itself.

That is the reason `lab-ranges.json` now types every figure with a `kind` instead of
storing one number per lab-element pair. The summariser had flattened the distinction; the
direct read recovered it.

### Still open

- **Sulphur / sulphate.** Triton labels the parameter "Sulphate" throughout, including its
  dosing line, but publishes 900 mg/L — which is the elemental sulphur figure (seawater
  holds ~905 mg/L as S, ~2712 mg/L as SO₄²⁻). Recorded against `S` with
  `speciesInferred: true` and the ambiguity written out in `speciesNote`. Not resolved,
  and deliberately not resolved silently.
- **Iron is a ceiling**, "should remain below 1 µg/L" — stored as `kind: 'ceiling'`.
  Triton publishes no natural-seawater figure for iron.
- Triton's full 45-parameter table is behind the lab portal and is not public.

---

## Fauna Marin — publishes reference values, extraction not started

**Yes, it publishes.** <https://www.faunamarin.de/wissensdatenbank/> is a public knowledge
base with one page per element, plus a "Salinitätslinie" table of the major elements.
Read at index level only, 2026-08-02; no values extracted.

Worth recording from the index page, because a laboratory states independently the rule
this project implemented for salinity normalisation:

> "Je geringer der Salzgehalt des Wassers, umso geringer die Konzentration aller darin
> gelösten Makroelemente. Bei Spurenelementen spielt der Salzgehalt eine untergeordnete
> Rolle" — the lower the salinity, the lower every dissolved macroelement; for trace
> elements salinity plays a subordinate role.

That is the conservative/non-conservative split in `CONSERVATIVE_ELEMENTS`, from a source
outside this project. It also states that reference values assume 35 PSU.

**Next:** enumerate the per-element pages under the knowledge base and read them directly.

---

## ICP Analysis — out of business, July 2024

A forum member reported the laboratory had ceased trading. **Confirmed from the primary
source**, its own homepage as archived by the Internet Archive:

> ICP Analysis is closing down. We will be running testing until July 10th. Please send in
> your tests.
>
> — <https://web.archive.org/web/20240619060557/https://icp-analysis.com/>, snapshot
> 2024-06-19, read 2026-08-02

The Internet Archive's own record agrees: last HTTP 200 on **2024-06-19**, 404 by
**2024-09-18**, 403 in January 2025, 301 since. `icp-analysis.com` returns 404 today.

Note on sourcing: forum threads discussing the closure exist on several sites, and were
**not** used — the announcement on the company's own page is a primary source and does not
need them. The forum member's report is corroborated, not relied upon.

Stays in `absentLabs`, but the reason changes from "publishes no ranges" to "out of
business". It never published reference values while trading.

---

## Reef Labs — ranges exist but are not public

<https://www.reef-labs.com/post/how-to-read-the-results-of-your-icp-oes-water-test-from-the-icp-lab>,
read 2026-08-02, states that each element tab in the results dashboard "can be expanded to
show additional information about the importance of the element, the recommended ranges,
and the detection limits", and that their recommendations come from "a critical analysis
of published papers ... and thousands of tests we've performed".

So the ranges exist and are described — but only inside a customer's own results view. No
public table was found.

Stays in `absentLabs`.

---

## Oceamo — deferring it was the wrong call

Recon only, 2026-08-02, prompted by a forum member saying Oceamo publishes more than the
others. It does, by a wide margin.

Each built-out parameter page carries, for one element:

- **natural seawater concentration with a literature citation** (cobalt 0.03 µg/l, selenium
  0.15 µg/l), footnoted to named papers;
- an **aquarium target range stated separately** from the natural value, and explicitly
  described as higher than it (cobalt 0.05–0.2 µg/l) — the only laboratory here that keeps
  those two ideas apart on the page;
- **detection limits per method**, ICP-OES and ICP-MS given separately, with a note on which
  is adequate for that element;
- **numeric measurement quality** — see below;
- **analyte stability in a stored sample** (cobalt: no significant change over 8 days at
  room temperature or −20 °C);
- toxicity thresholds from published coral studies, with citations.

### The part that overturned a finding

> Method: ICP-MS
> Mean accuracy @ 1 ppb: 95.61 (±3.69)% (9 Measurements split over 3 days)
> Mean accuracy @ 5 ppb: 95.82 (±1.48)% (9 Measurements split over 3 days)
> Mean accuracy @ 10 ppb: 96.35 (±1.31)% (9 Measurements split over 3 days)
> Mean accuracy @ 0.074 ppb: 94.97 (±9.35)% (18 Measurements on 18 consecutive days, CRM data)
>
> — <https://en.oceamo.com/post/wasserwerte/cobalt/>, read 2026-08-02

Accuracy against a known value, a dispersion, the number of measurements, the time span,
and certified reference material at the low end. This project had recorded that **no**
laboratory publishes an uncertainty. That was wrong, and is corrected in
`lab-ranges.json` → `measurementUncertainty._correction`.

The selenium page repeats the structure (101.66 ±3.36% at 1 ppb, and so on), so it is a
template rather than one enthusiastic page.

### The catch — re-checked 2026-08-05, and it is worse than "unknown"

**Only 2 of roughly 40 parameters have a page**, and they are the same 2 as before.
Checked directly against the raw HTML of both glossaries:

| Glossary | Parameter pages linked |
| --- | --- |
| <https://en.oceamo.com/good-2-know-about-water-parameters/> | cobalt, selenium |
| <https://oceamo.com/wasserwerte-glossar/> (German) | cobalt, selen |

Everything else — salinity, alkalinity, calcium, boron, bromide, chloride, potassium,
magnesium, sodium, strontium, sulphate, nickel — is plain text with no link. Probing the
slugs directly confirms it: `/post/wasserwerte/{calcium,magnesium,potassium,sodium,`
`strontium,nickel,salinity,alkalinity}/` all return **404**.

So it is no longer unknown. **Oceamo publishes no precision figure for any element this
comparison uses.** The two that exist are trace elements at ppb by ICP-MS.

Recorded in `lab-ranges.json` → `precisionData`. Values transcribed from the raw page text,
not from a summarising fetch:

| Element | Method | Level | Mean accuracy | Spread | n | Material |
| --- | --- | --- | --- | --- | --- | --- |
| Co | ICP-MS | 1 ppb | 95.61% | ±3.69% | 9 over 3 days | control sample |
| Co | ICP-MS | 5 ppb | 95.82% | ±1.48% | 9 over 3 days | control sample |
| Co | ICP-MS | 10 ppb | 96.35% | ±1.31% | 9 over 3 days | control sample |
| Co | ICP-MS | 0.074 ppb | 94.97% | ±9.35% | 18 over 18 days | CRM |
| Se | ICP-MS | 1 ppb | 101.66% | ±3.36% | 9 over 3 days | control sample |
| Se | ICP-MS | 5 ppb | 101.98% | ±2.03% | 9 over 3 days | control sample |
| Se | ICP-MS | 10 ppb | 102.50% | ±1.84% | 9 over 3 days | control sample |

The selenium page carries **no CRM row**; the cobalt page does. Not smoothed over.

### The fuller dataset — obtained and parsed, 2026-08-05

**Superseded everything below.** `PAC_2023`, "Oceamo Seawater ICP-MS, Control Sample and CRM
accuracy/precision data 2023", 49 pages, one parameter per page.

reef2reef.com still returns **HTTP 403** to script clients, so the file could not be fetched
here. It was supplied directly and parsed locally by
[`scripts/extract-oceamo-precision.mjs`](../../scripts/extract-oceamo-precision.mjs) into
`src/lib/data/oceamo-precision-2023.json`. **The PDF is not committed** — it is a forum
attachment — and is covered by `.gitignore`.

What it contains, per parameter: the method, and for each of 2-4 concentration levels the
mean accuracy, the dispersion, the number of measurements and the time span. **145 levels
across 49 parameters.**

| Family | Count | Parameters |
| --- | --- | --- |
| ICP-MS | 38 | Al As B Ba Be Bi Cd Ce Co Cr Cs Cu Fe Ga Hg I La Li Mn Mo Nd Ni Pb Rb Ru Sb Se Si Sn Sr Te Th Ti Tl U V W Zn |
| Ion chromatography | 9 | Br Ca F K Mg Na NO2 NO3 S |
| Titration | 1 | KH |
| UV/VIS photometry | 1 | PO4 |

**Chloride is absent.** Bromide, fluoride and sulphate are all present, so it is not a gap
in the anion run — the most abundant ion in seawater is the one major parameter with no
published dispersion anywhere in this project.

The extractor refuses to write if a single line fails to match. It did fail on the first
run: the lead and cadmium CRM rows wrap across a page break. Fixed by rejoining lines with
unbalanced brackets, not by loosening the pattern — a looser pattern would have accepted a
truncated row.

### The earlier thread — how this looked before the file arrived

A Reef2Reef thread is said to carry an Oceamo post with a full accuracy-and-precision PDF:
control samples at three concentrations per analyte, triplicate over three days, plus CRMs,
with nickel quoted as 101.70 (±3.32)% @ 1 ppb, 95.70 (±2.26)% @ 5 ppb, 95.05 (±1.85)% @
10 ppb, and 105.36 (±6.02)% @ 1.04 ppb CRM.

<https://www.reef2reef.com/threads/oceamo-icp-ms-seawater-accuracy-and-precision-data.1022616/>
returns **HTTP 403** to script clients. Not retried by other means — working around an
anti-bot block is out of scope. Oceamo's own site has no nickel page (404) and no
downloadable validation document that could be found, so those figures have **no source
this project can read**, and none of them is recorded. They appear here as a description of
an unread lead, not as data.

Consequence to state plainly: **whether that PDF covers the major elements is unknown.** If
it does, `precisionData` is materially incomplete and the "nobody publishes a dispersion for
these elements" finding would need revisiting.

**Next:** re-check the glossary periodically for new pages; the template exists, only the
pages are missing.

---

## Where this leaves the comparison

Two laboratories with recorded figures, one with a public source not yet extracted, two
with nothing public, one deferred. `scripts/build-comparison-table.mjs` regenerates the
article tables from whatever is recorded at the time.
