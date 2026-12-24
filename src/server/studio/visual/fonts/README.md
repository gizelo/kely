# Slide fonts

Unmodified releases under the SIL Open Font License 1.1, from github.com/google/fonts (`manrope`, `montserrat` and `ibm-plex-mono` retrieved on 19 Nov 2026). Each folder keeps its upstream `OFL.txt`. Every family covers Latin Extended (German) and Cyrillic (Ukrainian).

| Folder | Family | Used for |
| --- | --- | --- |
| `inter/` | Inter (variable) | Default body face; substitute for unknown sans families |
| `manrope/` | Manrope (variable, 200–800) | Default heading face |
| `montserrat/` | Montserrat (variable) | Brand heading when the kit names Montserrat or Poppins |
| `source-serif-4/` | Source Serif 4 (variable) | Display face of the Editorial look; substitute for serif families |
| `unbounded/` | Unbounded (variable, 200–900) | Brand heading when the owner picks it |
| `ibm-plex-mono/` | IBM Plex Mono Regular, Medium | Labels in the Index look; substitute for mono families |

The renderer never loads system or remote fonts: a brand font that is not listed here is mapped to the closest family above and the substitution is reported with the slide checks.
