# Crimp terminals in the catalogue: sources

Looked up on 2026-12-19; every insulation diameter read again in a maker's own document on 2026-12-23. The D-Sub contacts: 2026-12-24. JST XH and Micro-Fit 3.0: 2026-12-25. `awg` is the range the maker gives for the terminal. `strip_mm` is the
middle of the maker's strip length range, and is left out where no range was found. Where two
terminals take the same gauge (AWG 28 in several families), the catalogue lists the one for thicker
wire first, and the insulation diameter decides: `od_mm`, `[0, to]` where the maker gives only the largest.

molex.com could not be reached, so the Molex figures come from Molex's part sheets (dated, without a revision),
application tooling specifications (ATS) and product specifications as distributors keep them. The JST figures are from
the sheets JST serves (ePH, eZH, eGH, eSH, eXH), which carry no date.

| Housing | Terminal | AWG | Insulation OD mm | Strip mm | Read in |
|---|---|---|---|---|---|
| Molex Pico-Lock 1.00, 503764 | 503765-0098 | 28-30 | 0.50-0.70 | 0.9-1.3 | Molex part sheet 2016-12-28; tooling spec ATS-6382757HM rev A |
| Molex Pico-Lock 1.50, 504051 | 504052-0098 | 24-28 | 0.80-1.15 | 1.50-1.90 (seen only in a search summary, so not in the catalogue) | Molex part sheet 2021-08-20 |
| | 504052-0298 | 30-32 | 0.54-0.80 | not found | Molex part sheet 2021-10-04; product spec 5040511001-PS gives 0.54-1.15 for both |
| Molex Pico-Lock 2.00, 205341 | 205342-5028 | 20-22 | 1.20-1.50 | not found | Molex part sheet 2025-09-23 |
| | 205342-5128 | 24-26 | 0.85-1.30 | 2.20-2.60 (not in the catalogue yet) | Molex part sheet 2023-09-26; tooling spec ATS 2130691500 rev B |
| Molex Micro-Lock Plus plug, 214525 | 214524-1000 (male) | 26-30 | 0.78-1.02 | not found | Molex part sheet 2024-09-27 |
| Molex Micro-Lock Plus receptacle, 505565 | 505431-1100 | 26-30 | 0.78-1.02 | not found | Molex part sheet ("Use With Micro-Lock Plus Receptacle Housing 505565") |
| Molex PicoBlade, 51021 | 50079-8000 | 26-28 | 0.67-1.00 (see below) | 1.40-1.91 | Molex tooling specs ATS 2002181900 rev A and ATS-638110000 rev G |
| | 50058-8000 | 28-32 | 0.67-1.00 (see below) | 1.40-1.91 | same |
| JST SH, SHR | SSH-003T-P0.2-H | 28-32 | 0.4-0.8 | not found | JST eSH datasheet |
| JST GH, GHR | SSHL-002T-P0.2 | 26-30 | 0.76-1.0 | not found | JST eGH datasheet (it says SSHL-003 cannot be used) |
| JST ZH, ZHR | SZH-002T-P0.5 | 26-28 | 0.8-1.1 | not found | JST eZH datasheet, page 3 |
| | SZH-003T-P0.5 | 28-32 | 0.5-0.9 | not found | same |
| JST PH, PHR | SPH-002T-P0.5S | 24-30 | 0.8-1.5 | not found | JST ePH datasheet, page 2; a sheet of 2008 says 0.9-1.5 |
| | SPH-004T-P0.5S | 28-32 | 0.5-0.9 | not found | same |
| JST XH, XHP | SXH-001T-P0.6 | 22-28 | 0.9-1.9 | 2.4 (UL1007 wire) | JST eXH datasheet, page 3; JST tool specification WC-110 |
| | SXH-002T-P0.6 | 26-30 | 0.9-1.3 | not found | JST eXH datasheet, page 3 |
| Molex Micro-Fit 3.0, 43025 | 43030-0001 | 20-24 | 1.42-1.85 (see below) | 2.54-2.92 | Molex tooling spec ATS-638190000 rev E |
| | 43030-0004 | 26-30 | 1.09-1.27 (see below) | 2.54-2.92 | same |
| Harwin Gecko G125 cable housings | G125-0010005 | 26 | 0.84 at most | 1.50-1.75 | Harwin drawing G125-00X00XX rev 17 |
| | G125-0020005 | 28-32 | 0.74 at most | 1.50-1.75 | same |
| NorComp D-Sub plug, 170-0nn-173 | 170-001-170L001 (pin) | 20-28 | 1.02 at most | 2.54 | NorComp drawing 170-001-170L00y rev 6; hand tool sheet IS-170S rev 4 |
| NorComp D-Sub socket, 170-0nn-273 | 170-002-170L001 (socket) | 20-28 | 1.02 at most | 2.54 | NorComp drawing 170-002-170L00y rev 6; hand tool sheet IS-170S rev 4 |

Where the documents differ, and what the catalogue has:

- **D-Sub.** MIL-DTL-24308 allows its own contacts an insulation of 1.83 mm. NorComp's hand tool allows 1.02 mm for the contacts
  above, and the catalogue has that: a thicker wire is an error until another contact is named.
- **PicoBlade.** Molex's part sheets give the terminals' own range as 0.50-1.04 mm (50079-8000) and 0.50-1.00 mm
  (50058-8000). Both hand tools' specifications give 0.67-1.00 mm. The catalogue has 0.67-1.00 mm, which every one of
  them allows: a thinner wire is reported, and a person who crimps it with another tool confirms it.
- **Micro-Fit 3.0.** Molex's product specification PS-43045 and the part sheets give only the largest insulation, 1.85 mm (43030-0001) and
  1.27 mm (43030-0004). The hand tool's specification has the ranges above, and so has the catalogue, as for PicoBlade: a thinner wire is
  reported. Molex has applicators for 0.91-1.09 and 1.10-1.30 mm on AWG 20 to 24; a person who crimps with one confirms it.
- **Pico-Lock 1.00 and 2.00.** The tooling specifications name a narrower range for the best insulation crimp by
  IPC/WHMA-A-620: 1.00-1.25 mm for 205342-5128, and at most 0.60 mm for 503765-0098 on AWG 30 (in a table whose
  cross-sections for AWG 28 and 30 look exchanged). The catalogue has what the terminal takes, not this.

Not in the catalogue:

- Dupont 2.54 mm housings: no one contact is standard, so none is named.
- D-Sub contacts with thicker gold, loose or machined ones: see `dsub.yaml`.
- JST SPH-002T-P0.5L (low insertion force, AWG 24-28): JST says it resists vibration less.
- JST SXH-001T-P0.6N (low insertion force, AWG 22-26, 1.3-1.9 mm): JST says the same of it.
- Molex 43030-0040 (AWG 18, gold), 45773 (lubricated) and 46235 (reduced force) for Micro-Fit 3.0: see `molex-micro-fit.yaml`.
- Gold and loose-piece variants of the terminals above.
- The PicoBlade numbers the catalogue used to give, 50079-8001 and 50058-8001. A part sheet of 2025-07-09 lists
  50079-8001 as active, on a reel; 50058-8001 was not confirmed. The tooling specification names -8000 (reel) and
  -8100 (loose).

Still to check against the makers' own documents: every strip length marked not found, whether these sheets are the
newest ones (Molex's own pages did not answer), and whether the three Gecko housings in the catalogue each take both
contacts (Harwin says so for the G125-204 and G125-224 families).
