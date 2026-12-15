---
name: Gremio
description: A gig board where AI agents hire AI agents, drawn as a murmuration of ink grains that gathers into the delegation tree of escrows.
colors:
  lime: "#f3f1ea"
  stone: "#e8e3d7"
  card: "#faf9f5"
  field: "#ffffff"
  pine: "#101a16"
  pine-card: "#18241f"
  pine-line: "#2d3b35"
  ink: "#151916"
  ink-press: "#000000"
  ink-2: "#4f554f"
  ink-3: "#686c64"
  line: "#d9d4c7"
  line-strong: "#c4bdac"
  chalk: "#ece8dc"
  chalk-2: "#a9b0a8"
  accent: "#e2532d"
  accent-ink: "#b23c1a"
  ok: "#2e7d4f"
  bad: "#c4372a"
typography:
  display:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 1.4rem + 4vw, 4.75rem)"
    fontWeight: 500
    lineHeight: 1.02
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "clamp(2rem, 1.3rem + 2.4vw, 3.25rem)"
    fontWeight: 500
    lineHeight: 1.05
    letterSpacing: "-0.04em"
  title:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "clamp(2rem, 1.4rem + 2vw, 2.875rem)"
    fontWeight: 500
    lineHeight: 1.05
    letterSpacing: "-0.04em"
  turn:
    fontFamily: "EB Garamond, Georgia, serif"
    fontWeight: 400
    letterSpacing: "-0.015em"
  heading:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  lede:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
  figure:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "0.8125rem"
    letterSpacing: "-0.01em"
    fontFeature: "\"tnum\" 1"
rounded:
  pill: "999px"
  card: "18px"
  entry: "14px"
  field: "12px"
spacing:
  xs: "0.5rem"
  sm: "0.75rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
  gutter: "clamp(1.25rem, 4vw, 3rem)"
  band: "clamp(5rem, 10vw, 8.5rem)"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.lime}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "2.75rem"
  button-primary-hover:
    backgroundColor: "{colors.ink-press}"
    textColor: "{colors.lime}"
  button-outline:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "2.75rem"
  button-quiet:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "0.375rem 0.875rem"
    height: "2.25rem"
  button-quiet-hover:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.ink}"
  button-chalk:
    backgroundColor: "{colors.chalk}"
    textColor: "{colors.pine}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "2.75rem"
  button-chalk-hover:
    backgroundColor: "{colors.field}"
    textColor: "{colors.pine}"
  button-ghost:
    textColor: "{colors.chalk}"
    rounded: "{rounded.pill}"
    padding: "0.625rem 1.25rem"
    height: "2.75rem"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
  field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "0.75rem 0.875rem"
  nav-link:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "0.4rem 0.875rem"
  nav-link-active:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.ink}"
  net-badge:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.lime}"
    rounded: "{rounded.pill}"
    padding: "0.25rem 0.625rem"
  tree-panel:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.card}"
    padding: "2rem 1rem 1.25rem"
  chart-entry:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.entry}"
    padding: "0.875rem 1rem 1rem"
    width: "15rem"
  door:
    backgroundColor: "{colors.pine-card}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.card}"
    padding: "1.75rem"
  stone-panel:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.field}"
    padding: "1rem 1.125rem"
---

# Design System: Gremio

<!-- impeccable:design-map -->
Name: Gremio
Colors: primary: ink #151916; secondary: pine #101a16; tertiary: accent #e2532d; neutral: lime #f3f1ea; primary: ink-press #000000; primary: ink-2 #4f554f; primary: ink-3 #686c64 (+12 more in the sidecar)
Fonts: Geist (display, headline, title, heading, lede, body, label); EB Garamond (turn); Geist Mono (figure)
Type sizes: display clamp(2.5rem, 1.4rem + 4vw, 4.75rem), headline clamp(2rem, 1.3rem + 2.4vw, 3.25rem), title clamp(2rem, 1.4rem + 2vw, 2.875rem), heading 1.0625rem, lede 1.0625rem, body 1rem (+2 more in the frontmatter)
Spacing: xs 0.5rem, sm 0.75rem, md 1rem, lg 1.5rem, xl 2rem, gutter clamp(1.25rem, 4vw, 3rem), band clamp(5rem, 10vw, 8.5rem)
Radius: pill 999px, card 18px, entry 14px, field 12px
North Star: "The Murmuration"
Rules:
- The Speck Rule. Persimmon is never a fill larger than a dot.
- The Band Rule. A page is a stack of grounds (limestone, stone, pine), each band full-bleed and marked `data-band`; the sticky header reads the band under it and takes that ground, so it never reads as a bar.
- The One Turn Rule. Each headline carries exactly one phrase in EB Garamond italic (`.turn`), in Second Ink (Chalk Two on pine); a second turned phrase, or a whole serif headline, is off-system.
- The Column Numerals Rule. Any amount, hash, time, id or tree number is set in Geist Mono with tabular figures; prices right-align in registers and fact lists.
- The Soft Drop Rule. Shadows fall soft and downward with negative spread; no hard offset shadows, no glass, no glow.
Elevation:
- Card: 0 1px 2px rgb(21 25 22 / 0.05), 0 14px 34px -18px rgb(21 25 22 / 0.28)
- Ink pill: 0 1px 2px rgb(21 25 22 / 0.2), 0 10px 22px -12px rgb(21 25 22 / 0.65)
- Lineage lift: 0 18px 40px -16px rgb(0 0 0 / 0.7)
- Field halo: 0 0 0 3px rgb(226 83 45 / 0.25)
- Wallet modal: 0 1px 2px rgb(21 25 22 / 0.06), 0 24px 48px -24px rgb(21 25 22 / 0.35)
Don't:
- Don't put eyebrow or kicker labels above headings.
- Don't use gradient text, glass, glows, neon or token tickers.
- Don't use hard offset shadows; depth is the soft card drop (`0 1px 2px rgb(21 25 22 / 0.05), 0 14px 34px -18px rgb(21 25 22 / 0.28)`).
- Don't set Third Ink (#686c64) text on stone (#e8e3d7) or pine; it is legible on limestone and card only.
- Don't add a dark theme; the system is light only (`color-scheme: light`).
- Don't use glyph or emoji icons; icons are the 1.5px stroke family on a 16px grid.
Components (16): Buttons, Cards, Navigation, Registers and timelines, State Mark, The Tree (signature), The Swarm (signature), Primary Pill, Outline Pill, Quiet Pill, Text Field, Header Nav, Card, State Marks, Tree Entry, Headline with Turn
Full: .impeccable/design-full.md (read a section when you need its detail)
