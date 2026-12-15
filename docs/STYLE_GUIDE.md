# Skipper Inc. — Visual style guide (from the cover art)

Source art: `art/cover/` (16:9, 2:3 and 1:1 covers: chrome-and-leather helm wheel rising out of
stylized waves, big yellow sun, cream clouds, chunky italic logo).

> **Update (prototype feedback):** the in-game look is now **semi-realistic** (physically-inspired water,
> sky and clouds, HDR + bloom + filmic tone mapping). The covers stay the brand/marketing look; the palette
> below still drives UI, logo and boat livery, but the sea and sky follow real-world colours.

## Mood
Bright, sunny, punchy and cartoon-like. Painterly "anime-wave" water with white foam curls, saturated
tropical colors, glossy chrome details. Fun and welcoming rather than gritty simulation.
-> In-game: **stylized, saturated low-poly** with toon-leaning water shading, bold outlines on UI.

## Palette (approximate, sampled/eyeballed from the covers; refine against final art)
| Role | Hex |
|---|---|
| Sky cyan | `#00CDE9` |
| Sky light / haze | `#C9EAEE` |
| Sun yellow | `#FFC42E` |
| Cloud cream | `#FEF0C3` |
| Water bright | `#0297E3` |
| Water mid | `#009DE3` |
| Water deep | `#0057AB` |
| Logo navy (outline, UI text) | `#0B2A6B` |
| Accent orange (logo swoosh, CTAs) | `#FF6B2C` |
| Foam white | `#FFFFFF` |
| Steel / chrome | `#C8CFD8` / `#767D8D` |
| Leather black | `#1E232B` |

Usage: navy for text and panel outlines, orange for primary buttons and "money/reward" highlights,
yellow for reputation/stars, cyan/blue family for HUD backgrounds. Keep contrast >= 4.5:1 for text.

## Typography
- **Logo / headings:** heavy italic script-sans with white fill, thick navy outline and orange drop-swoosh.
  Use a free lookalike for headings (candidates: *Lilita One*, *Bowlby One*, *Paytone One*,
  *Chango*) — final pick TBD; all are OFL on Google Fonts. Bundle the woff2 locally (no CDN on CrazyGames).
- **Body / HUD numbers:** a clean rounded sans (e.g. *Nunito*, *Baloo 2*) with tabular figures for money/speed.
- Headings get a text-stroke (navy) + hard orange offset shadow to echo the logo.

## UI language
- Rounded, chunky panels with navy outline and subtle gloss; helm-wheel motif for loading spinner,
  steering input, and the "Skipper rank" badge.
- Water emblem (the wave on the wheel hub) = app icon / reputation emblem.
- The logo is the finished title; keep it as an image asset for the title screen and CrazyGames thumbnails
  (landscape 16:9, portrait 2:3, square 1:1 already match CrazyGames cover formats).

## 3D / ocean implications
- Ocean: toon-ish gradient (bright cyan shallows -> `#0057AB` deep), stylized white foam curls on crests,
  bold crest highlights; strong sun glow and warm rim light.
- Sky: clear saturated cyan gradient with cartoon cumulus; sun as a large soft disc.
- Weather variants keep the same stylization (desaturate toward slate-blue in storms, never photoreal).
