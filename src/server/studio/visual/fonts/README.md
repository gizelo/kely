# Slide fonts

Unmodified releases under the SIL Open Font License 1.1, copied from `scripts/spike/visual/fonts/` (sources listed there). Each folder keeps its upstream `OFL.txt`. Every family covers Latin Extended (German) and Cyrillic (Russian).

| Folder | Family | Used for |
| --- | --- | --- |
| `inter/` | Inter (variable) | Default body face; substitute for unknown sans families |
| `manrope/` | Manrope (variable, 200–800) | Default heading face |
| `montserrat/` | Montserrat (variable) | Brand heading when the kit names Montserrat or Poppins |
| `golos-text/` | Golos Text (variable) | Brand body when the kit names it |
| `source-serif-4/` | Source Serif 4 (variable) | Display face of the Editorial look; substitute for serif families |
| `unbounded/` | Unbounded (variable, 200–900) | Brand heading when the owner picks it |
| `ibm-plex-mono/` | IBM Plex Mono Regular, Medium | Labels in the Index look; substitute for mono families |

The renderer never loads system or remote fonts: a brand font that is not listed here is mapped to the closest family above and the substitution is reported with the slide checks.
