---
version: 1.0
name: StrafeLab
description: "A confident dark-canvas esports platform that treats the screen like a working
  artboard — near-pure black surfaces, white display type set in Barlow Condensed with
  aggressive negative tracking, and a single confident cyan (#00b4ff) reserved for
  hyperlinks, focus rings, and selection states. The page rhythm is broken by oversized
  vibrant gradient atmosphere cards — magenta, violet, orange spotlights — that act as
  living showcase tiles, not decoration. Every CTA is a white pill on dark; every card
  is a charcoal surface; every section title pulls letter-spacing tight enough to feel
  like a poster."

colors:
  primary: "#ffffff"           # White — every primary CTA pill and display headline
  on-primary: "#000000"        # Black text on white pill CTA
  accent: "#00b4ff"            # Brand cyan — hyperlinks, focus rings, selection states ONLY
  ink: "#ffffff"               # All headline and primary body type
  ink-muted: "#999999"         # Secondary type — meta, footer, labels, deselected states
  canvas: "#090909"            # Page background — near-pure black
  surface-1: "#141414"         # Cards, secondary buttons, mockup tiles
  surface-2: "#1c1c1c"         # Featured cards, selected tabs, elevated panels
  hairline: "#262626"          # 1px borders — inputs, dividers, comparison rows
  hairline-soft: "#1a1a1a"     # Subtler dividers — FAQ rows, footer column rules
  inverse-canvas: "#ffffff"    # Light panel surfaces (light-on-dark pill CTAs)
  inverse-ink: "#000000"       # Text on inverse-canvas
  gradient-magenta: "#d44df0"  # Spotlight card variant
  gradient-violet: "#6a4cf5"   # Spotlight card variant — most common
  gradient-orange: "#ff7a3d"   # Spotlight card variant — sunset wash
  gradient-coral: "#ff5577"    # Spotlight card variant — coral/pink
  semantic-success: "#22c55e"  # green-500
  semantic-error: "#ef4444"    # red-500
  semantic-warning: "#f97316"  # orange-500
  status-open: "#10b981"       # emerald-500 — tournament registration open stripe
  status-ongoing: "#3b82f6"    # blue-500 — tournament ongoing stripe
  status-draft: "#8b5cf6"      # violet-500 — tournament draft stripe

typography:
  display-xxl:
    fontFamily: Barlow Condensed
    fontSize: 110px
    fontWeight: 700
    lineHeight: 0.85
    letterSpacing: -4px
    note: "GT Walsheim substitute. Barlow is already condensed — use -4px not -5.5px."
  display-xl:
    fontFamily: Barlow Condensed
    fontSize: 85px
    fontWeight: 700
    lineHeight: 0.95
    letterSpacing: -3px
  display-lg:
    fontFamily: Barlow Condensed
    fontSize: 62px
    fontWeight: 700
    lineHeight: 1.00
    letterSpacing: -2.5px
  display-md:
    fontFamily: Barlow Condensed
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.13
    letterSpacing: -1px
  headline:
    fontFamily: Inter
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.20
    letterSpacing: -0.8px
  subhead:
    fontFamily: Inter Variable
    fontSize: 24px
    fontWeight: 400
    lineHeight: 1.30
    letterSpacing: -0.01px
    fontFeature: cv11
  body-lg:
    fontFamily: Inter Variable
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.30
    letterSpacing: -0.18px
    fontFeature: cv11
  body:
    fontFamily: Inter Variable
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.30
    letterSpacing: -0.15px
    fontFeature: cv11
  body-sm:
    fontFamily: Inter Variable
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.40
    letterSpacing: -0.14px
    fontFeature: cv11
  caption:
    fontFamily: Inter Variable
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.20
    letterSpacing: -0.13px
    fontFeature: cv11
  micro:
    fontFamily: Inter Variable
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.20
    letterSpacing: -0.12px
    fontFeature: cv11
  button:
    fontFamily: Inter Variable
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.0
    letterSpacing: -0.14px
    fontFeature: cv11

rounded:
  xs: 4px
  sm: 6px
  md: 10px
  lg: 15px
  xl: 20px
  xxl: 30px
  pill: 100px
  full: 9999px

spacing:
  hair: 1px
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 15px
  lg: 20px
  xl: 30px
  xxl: 40px
  section: 96px

components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: 10px 15px
    note: "WHITE pill on dark canvas. This is the brand CTA. Not cyan — white."
  button-secondary:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: 10px 15px
  button-translucent:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.xxl}"
    padding: 8px 14px
  button-icon-circular:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: 40px
  card:
    backgroundColor: "{colors.surface-1}"
    borderColor: "{colors.hairline}"
    rounded: "{rounded.xl}"
    padding: 20px
  card-featured:
    backgroundColor: "{colors.surface-2}"
    borderColor: "{colors.hairline}"
    rounded: "{rounded.xl}"
    padding: 24px
  gradient-spotlight-card:
    backgroundColor: "{colors.gradient-violet}"
    textColor: "{colors.ink}"
    typography: "{typography.subhead}"
    rounded: "{rounded.xxl}"
    padding: 32px
    note: "The brand's atmosphere device. One or two per long page. Not a section background — a card."
  gradient-spotlight-card-magenta:
    backgroundColor: "{colors.gradient-magenta}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xxl}"
    padding: 32px
  gradient-spotlight-card-orange:
    backgroundColor: "{colors.gradient-orange}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xxl}"
    padding: 32px
  tournament-card:
    backgroundColor: "{colors.surface-1}"
    stripeWidth: 3px
    rounded: "{rounded.xl}"
    note: "Status color lives ONLY in the left 3px stripe. Card bg is always flat surface-1."
  input:
    backgroundColor: "{colors.surface-1}"
    borderColor: "{colors.hairline}"
    textColor: "{colors.ink}"
    focusRing: "{colors.accent}"
    rounded: "{rounded.md}"
    padding: 10px 14px
  nav:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    height: 56px
    note: "Sticky bar on canvas. Active link = accent underline, not filled background."
---

## Overview

StrafeLab's canvas is a near-pure black artboard — `{colors.canvas}` everywhere, no light
interludes. On top of it sits oversized white display type set in **Barlow Condensed** with
letter-spacing pulled to aggressive negative values. The page reads like a poster: one
assertive statement per band, generous breathing room above and below.

The single accent is `{colors.accent}` — used scarcely, only for hyperlinks, focus rings,
and selection states. The brand chrome is otherwise monochrome: **white pill CTAs** on black,
charcoal cards, gray secondary text. What makes StrafeLab visually distinct is the rhythm
break — every few sections the page drops in a **vibrant gradient spotlight card**: violet,
magenta, orange, or coral. These are individual cards inside a dark grid, not section
backgrounds.

Body type is **Inter Variable** with OpenType character variants (`cv11`, `cv05`, `cv01`)
kept on — they give Inter its custom-tuned feel without a proprietary typeface.

**Key Characteristics:**
- Black-canvas system: `{colors.canvas}` is the surface for every page and section — no light alternating bands.
- Aggressive negative letter-spacing on display sizes creates a poster-grade headline cadence.
- **Primary CTA is a white pill** (`{components.button-primary}`) — white background, black text. Not cyan.
- `{colors.accent}` is reserved for hyperlinks, focus rings, and active indicators — never a button fill.
- Gradient spotlight cards (violet, magenta, orange, coral) are the brand's atmosphere device — one or two per page.
- Surface hierarchy: canvas → surface-1 → surface-2. Depth is communicated by lift, not by shadows or glows.
- Tournament status lives in a 3px left stripe only — never as a card background tint.

## Colors

### Brand & Accent
- **White** (`{colors.primary}`): Brand primary surface. Every primary CTA pill, every display headline, every body line on canvas.
- **Cyan** (`{colors.accent}`): Single chromatic accent. Hyperlinks, focused-input rings, active nav indicators. Never used as a button fill or a background.

### Surfaces
- **Canvas** (`{colors.canvas}`): Default page background — near-pure black. All sections live here.
- **Surface 1** (`{colors.surface-1}`): One step above canvas — cards, secondary buttons, mockup tiles.
- **Surface 2** (`{colors.surface-2}`): Two steps above — featured cards, selected tabs, elevated panels.
- **Hairline** (`{colors.hairline}`): 1px borders on inputs and dividers.
- **Hairline Soft** (`{colors.hairline-soft}`): Subtler dividers — between rows and footer columns.

### Text
- **Ink** (`{colors.ink}`): All headline and body type — pure white.
- **Ink Muted** (`{colors.ink-muted}`): Secondary type — mid-gray (#999999) for meta info, labels, footer, deselected tabs. Hierarchy on dark canvas is **ink → ink-muted**, not weight changes.

### Gradient Spotlight (signature)
- **Violet** (`{colors.gradient-violet}`): Most common spotlight card variant.
- **Magenta** (`{colors.gradient-magenta}`): Spotlight card variant.
- **Orange** (`{colors.gradient-orange}`): Sunset-wash spotlight card variant.
- **Coral** (`{colors.gradient-coral}`): Spotlight card variant.

These four sit as oversized atmospheric tiles inside otherwise monochrome card grids — a dark canvas with one or two glowing spotlight cards is a recurring signature.

### Tournament Status Stripes
- Open: `{colors.status-open}` (emerald) — 3px left stripe only
- Ongoing: `{colors.status-ongoing}` (blue) — 3px left stripe only
- Draft: `{colors.status-draft}` (violet) — 3px left stripe only
- Upcoming / Completed: slate

## Typography

### Font Families
- **Barlow Condensed** — Display typeface (substitute for Framer's GT Walsheim Medium). Bold,
  confident at large sizes with aggressive negative tracking. Used for all display-* tokens.
- **Inter Variable** — Body typeface. Enable OpenType variants `cv01`, `cv05`, `cv11` wherever
  possible — the result is a body voice that feels custom-tuned (single-storey "a", alternate "g").
- **Inter** — Used for the `{typography.headline}` token (22px tier).

### Hierarchy

| Token | Size | Weight | Line Height | Letter Spacing | Use |
|---|---|---|---|---|---|
| `display-xxl` | 110px | 700 | 0.85 | -4px | Largest hero headline |
| `display-xl` | 85px | 700 | 0.95 | -3px | Section opener headlines |
| `display-lg` | 62px | 700 | 1.00 | -2.5px | Sub-section openers |
| `display-md` | 32px | 700 | 1.13 | -1px | Card titles, smaller display |
| `headline` | 22px | 700 | 1.20 | -0.8px | Panel headings, modal titles |
| `subhead` | 24px | 400 | 1.30 | -0.01px | Lead body next to display headlines |
| `body-lg` | 18px | 400 | 1.30 | -0.18px | Hero subhead, lead paragraphs |
| `body` | 15px | 400 | 1.30 | -0.15px | Default body, card descriptions |
| `body-sm` | 14px | 500 | 1.40 | -0.14px | Dense data, comparison rows |
| `caption` | 13px | 500 | 1.20 | -0.13px | Eyebrows, footer columns, meta |
| `micro` | 12px | 400 | 1.20 | -0.12px | Disclaimers, footnotes |
| `button` | 14px | 500 | 1.0 | -0.14px | All button labels |

### Principles
- **Letter-spacing scales with size, hard.** Display-xxl pulls -4px; body sticks to -0.15px. The result: posters at the top, comfortable reading at body.
- **Weight stays in a narrow band.** Display at 700, body at 400, body-sm/caption at 500. Hierarchy is carried by size + tracking, not weight ramps.
- **Tight line-heights.** Even body runs at 1.30 — denser than typical SaaS.

## Components

### Buttons
- **Primary** (`{components.button-primary}`): **White pill, black text.** The only primary CTA shape. Background `{colors.primary}`, text `{colors.on-primary}`, padding 10px 15px, rounded `{rounded.pill}`.
- **Secondary** (`{components.button-secondary}`): Charcoal pill. Background `{colors.surface-1}`, text `{colors.ink}`, same padding and pill shape.
- **Translucent** (`{components.button-translucent}`): Used on top of gradient cards or busy backgrounds. Background `{colors.surface-2}`, rounded `{rounded.xxl}`.
- **Icon Circular** (`{components.button-icon-circular}`): 40px circle for icon actions.

### Cards
- **Default** (`{components.card}`): `{colors.surface-1}` background, `{colors.hairline}` border, `{rounded.xl}` corners.
- **Featured** (`{components.card-featured}`): One surface step up (`{colors.surface-2}`). Used for featured pricing tiers or highlighted content. No colored tints.
- **Gradient Spotlight** (`{components.gradient-spotlight-card}`): The brand's atmosphere device. Violet, magenta, orange, or coral — dropped into a dark card grid as a visual break. Use one or two per long page. Never as a section background.

### Tournament Cards
- Left 3px stripe = the only status color signal.
- Card background is always flat `{colors.surface-1}` — no tinted fills.

### Inputs
- Background `{colors.surface-1}`, border `{colors.hairline}`, rounded `{rounded.md}`.
- Focus: `{colors.accent}` 1px ring — surface does not change.

### Navigation
- Sticky bar on `{colors.canvas}`, height 56px.
- Active link: `{colors.accent}` 2px bottom border — not a filled background.
- Nav CTAs are pill-shaped (secondary pill for "Sign in", primary white pill for main CTA).

## Elevation & Depth

| Level | Treatment | Use |
|---|---|---|
| 0 (flat) | No shadow, no border | Canvas-mounted display type, FAQ rows, footer |
| 1 (charcoal) | `{colors.surface-1}` lift | Cards, secondary buttons, mockup tiles |
| 2 (elevated) | `{colors.surface-2}` lift | Featured cards, selected tabs |
| 3 (focus) | `rgba(0,180,255,0.15)` 1px ring | Focused inputs, selected options |

Gradient spotlight cards are the dominant depth device — color saturation against black canvas substitutes for shadow-driven elevation. No glow box-shadows.

## Do's and Don'ts

### Do
- Keep `{colors.canvas}` as the surface for every page, section, hero, footer — no light bands.
- Push display-size letter-spacing aggressively negative — it's the brand signature, not an accident.
- Use `{colors.accent}` only for hyperlinks, focus rings, and active indicators.
- Drop one or two gradient spotlight cards into a card grid as the atmosphere device.
- Compose every CTA as a pill (`{rounded.pill}`): white fill (primary) or charcoal fill (secondary).
- Use surface lift (canvas → surface-1 → surface-2) to mark hierarchy, not opacity changes.
- Status signals on tournament cards: left stripe only.

### Don't
- Don't use `{colors.accent}` (cyan) as a button fill or card background. It's a signal color, not a surface.
- Don't introduce mid-tone gray text outside `{colors.ink-muted}`. The hierarchy is binary: ink or ink-muted.
- Don't apply gradient backgrounds to whole page sections. Gradients are **cards**, not section grounds.
- Don't square off CTAs. Pill (`{rounded.pill}`) or full circle only.
- Don't reduce negative letter-spacing on display sizes. Reduce the font SIZE if needed, not the tracking.
- Don't add box-shadow glow effects to buttons or cards on hover. Use depth (surface lift) instead.
- Don't tint card backgrounds with status or brand colors.
- Don't combine more than one chromatic accent. The palette is monochrome + one cyan + the gradient family.
