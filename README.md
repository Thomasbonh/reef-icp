# reef-icp

Reads a supported ICP water analysis, normalises the results to one canonical model, and
shows how far sourced major elements sit from natural seawater without treating different
laboratories as interchangeable.

**Live: https://reef-icp.vercel.app**

Six labs analyse reef aquarium water — ATI, Triton, Fauna Marin, Oceamo, ICP Analysis,
Reef Labs — and each one has its own report format, its own units and its own reference
thresholds. The same number does not mean the same thing from one lab to the next, so
people stay with one supplier just to keep a comparable history.

PDFs are processed in memory and never stored by the application.

![Ten elements placed against natural seawater, fluorine 21% low](docs/screenshot.jpg)

*Above: an ATI report read and normalised to 35 PSU. Each bar runs from natural seawater
to the measured value. Chloride, sodium, magnesium, sulfur, calcium and potassium sit
within 1% of seawater; fluorine is 21% low. Every row says `not applicable` under
dispersion because this project holds no ATI-specific precision data — the gap is shown,
the resolvability is not claimed.*

After a successful read, the page can copy an optional anonymous beta summary. It contains
coverage counts and feedback questions only — no filename, user name, report or submission
identifier, date, or measurement value — and nothing is sent automatically.

## Evidence policy

- A laboratory's precision data applies only to that laboratory and method.
- A published dispersion is used only at the exact concentration level published by the
  source. The project does not interpolate, extrapolate or substitute the nearest level.
- A missing figure stays missing. Borrowed literature thresholds do not produce a verdict.
- Numerical distance from natural seawater is not a dosing recommendation.

The page includes a public evidence register stating what has been read, its source, what
is incomplete, and what the reader actually uses.

## State

Early. See [SPEC.md](SPEC.md) for the plan and the journal, and
[fixtures/PROVENANCE.md](fixtures/PROVENANCE.md) for where every test file comes from.

Done: fixture set, scaffold, canonical element registry, unit conversion layer, natural
seawater and lab reference data, the ATI parser — passing on all 11 real ATI fixtures,
both report generations — and the page: drop a PDF, get the table, the deviation scale and
an optional anonymous beta-feedback summary.

Next: validate the evidence register with experienced reefkeepers, then add parsers one
laboratory at a time. Cross-laboratory ranges may be displayed as separately sourced
claims, but they do not share a measurement-resolution verdict.

**ATI is the only lab that can be read**, and only from its German PDF layouts. Triton,
ICP Analysis and Reef Labs publish no PDF at all; Oceamo and Fauna Marin have no working
parser. See [fixtures/PROVENANCE.md](fixtures/PROVENANCE.md).

## Commands

```bash
npm test          # vitest
npm run typecheck # tsc --noEmit
npm run build     # next build
npm run dev       # dev server
```

Regenerate the derived ATI data files after changing the captured catalogue:

```bash
node scripts/build-ati-data.mjs
```

## Layout

```
src/lib/elements/     canonical registry, units, decimal separators, reference data
src/lib/data/         generated data — labels, detection limits, seawater, lab ranges
src/lib/parsers/      one file per lab, text in, IcpReport[] out. Knows nothing about PDFs
src/lib/sources/      input adapters; pdf.ts is the only file that knows what a PDF is
src/lib/analysis.ts   report to display rows, and the deviation scale
src/app/              the page and POST /api/parse
fixtures/real/        real lab reports, never fabricated ones
fixtures/regression/  snapshots of current parser output; they freeze behaviour, they do
                      not validate it
```

Before making this public, work through [PUBLISH-CHECKLIST.md](PUBLISH-CHECKLIST.md).
