# Crimp terminals in the catalogue: sources

Looked up on 2026-12-19. `awg` is the range the maker gives for the terminal. `strip_mm` is the
middle of the maker's strip length range, and is left out where no range was found. Where two
terminals take the same gauge (AWG 28 in several families), the catalogue lists the one for thicker
wire first, and the insulation diameter decides in practice: the catalogue does not hold it yet.

molex.com and jst-mfg.com could not be reached, so the Molex figures come from Molex part sheets
and tooling specifications as mirrored by distributors, and the JST ZH and PH figures from older
copies of JST's catalogue pages.

| Housing | Terminal | AWG | Insulation OD mm | Strip mm | Read in |
|---|---|---|---|---|---|
| Molex Pico-Lock 1.00, 503764 | 503765-0098 | 28-30 | 0.50-0.70 | 0.9-1.3 | Molex part sheet; tooling spec ATS-6382757HM |
| Molex Pico-Lock 1.50, 504051 | 504052-0098 | 24-28 | 0.80-1.15 | 1.50-1.90 (seen only in a search summary, so not in the catalogue) | Molex part sheet |
| | 504052-0298 | 30-32 | not found | not found | Molex tool sheet 0638270900 |
| Molex Pico-Lock 2.00, 205341 | 205342-5028 | 20-22 | 1.20-1.50 | not found | Molex part sheet |
| | 205342-5128 | 24-26 | 0.85-1.30 | not found | Molex part sheet |
| Molex Micro-Lock Plus plug, 214525 | 214524-1000 (male) | 26-30 | 0.78-1.02 | not found | search summary of a Molex sheet only |
| Molex Micro-Lock Plus receptacle, 505565 | 505431-1100 | 26-30 | 0.78-1.02 | not found | Molex part sheet ("Use With Micro-Lock Plus Receptacle Housing 505565") |
| Molex PicoBlade, 51021 | 50079-8000 | 26-28 | 0.67-1.00 | 1.40-1.91 | Molex tooling spec ATS 2002181900 |
| | 50058-8000 | 28-32 | 0.67-1.00 | 1.40-1.91 | Molex part sheet; same tooling spec |
| JST SH, SHR | SSH-003T-P0.2-H | 28-32 | 0.4-0.8 | not found | JST eSH datasheet |
| JST GH, GHR | SSHL-002T-P0.2 | 26-30 | 0.76-1.0 | not found | JST eGH datasheet (it says SSHL-003 cannot be used) |
| JST ZH, ZHR | SZH-002T-P0.5 | 26-28 | 0.8-1.1 | not found | JST ZH catalogue pages, about 2005 |
| | SZH-003T-P0.5 | 28-32 | 0.5-0.9 | not found | same |
| JST PH, PHR | SPH-002T-P0.5S | 24-30 | 0.9-1.5 | not found | JST ePH datasheet, older copy |
| | SPH-004T-P0.5S | 28-32 | 0.5-0.9 | not found | same |
| Harwin Gecko G125 cable housings | G125-0010005 | 26 | 0.84 at most | 1.50-1.75 | Harwin drawing G125-00X00XX rev 17 |
| | G125-0020005 | 28-32 | 0.74 at most | 1.50-1.75 | same |

Not in the catalogue:

- Dupont 2.54 mm housings: no one contact is standard, so none is named.
- JST SPH-002T-P0.5L (low insertion force, AWG 24-28): JST says it resists vibration less.
- Gold and loose-piece variants of the terminals above.
- The PicoBlade numbers the catalogue used to give, 50079-8001 and 50058-8001, could not be
  confirmed as orderable parts; the tooling specification names -8000 (reel) and -8100 (loose).

Still to check against the makers' own documents: every strip length marked not found, the
Micro-Lock Plus plug terminal, and whether the three Gecko housings in the catalogue each take both
contacts (Harwin says so for the G125-204 and G125-224 families).
