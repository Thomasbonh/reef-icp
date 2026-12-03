# ATI web captures — read this before using them

These 22 files are **not PDFs**. They are captures of real ATI analyses as ATI serves
them on the public web, taken 2026-07-31 from `lab.atiaquaristik.com/publicAnalysis/<id>`,
with the portal set to English (`/lang/en`).

Every one of them is linked from ATI's own public page
<https://atinorthamerica.com/water-care/labs/>, under "public tanks". No share hash was
guessed, constructed, or enumerated; every id here was read off a link ATI published.

## What they are allowed to be used for

- **The canonical element registry and its multilingual aliases.** `_element-catalogue.json`
  holds ATI's own 50 parameters with their symbol, group, unit, detection limits and
  labels in de / en / fr / es / it / cn. This is ATI's data, not an inference.
- **The unit registry.** The only units ATI emits are `mg/l`, `µg/l`, `°dKH`, `PSU`.
- **Cross-checking a PDF parser's output.** Same lab, same generator, same numbers.
- **Realistic value distributions**, including out-of-range and below-detection cases,
  which the batch-certificate PDFs in `../ati/` do not have.

## What they must NOT be used for

**Do not write the PDF text grammar against these.** They carry no line ordering, no
label wrapping, no `---` / `n.n` markers — none of the things a PDF parser actually has
to survive. The PDF parser is written against `../ati/*.pdf` only.

## Shape

`ati-public-<id>.json`:

- `tank[]` — the aquarium water result set
- `rodi[]` — the RO/DI result set (ATI calls it the child analysis, `type: 3`)
- `salinityPsu`, `khValue`, `nitrateValue` — measured outside ICP (probe / titration)
- per row: `symbol`, `value` (`null` when below detection or not measured), `unit`,
  `idealValue`, `status`

`status` is ATI's verdict: `0` normal, `-1` low, `-2` very low, `1` high, `2` very high.

`_index.json` lists every capture with its date, salinity and how many values it carries.

## Redaction

One capture (`ati-public-13621.json`) had a person's name as its tank name. It was
replaced with `[tank name redacted]`. No other personal data is present — the public
analysis pages expose no customer name, address or email.
