---
version: 1.0
name: StrafeLab
description: "Dark-canvas competitive esports platform. Near-black surfaces,
  white display type set in Barlow Condensed with tight negative tracking, and
  a single confident cyan (#00b4ff) reserved for focus rings, active states,
  and links only. Cards are flat charcoal surfaces differentiated by lightness
  steps — no glow shadows, no tinted fills. The left stripe on tournament cards
  is the only per-status color signal."

colors:
  accent: "#00b4ff"           # brand-500 — focus rings, active nav, links ONLY. Never a fill.
  ink: "#f1f5f9"              # slate-100 — all headings and primary text
  ink-muted: "#64748b"        # slate-500 — secondary text, labels, meta
  canvas: "#080c14"           # slate-950 — page background
  surface-1: "#0d1220"        # slate-900 — card background
  surface-2: "#131927"        # slate-800 — elevated card, active tab bg
  hairline: "#1e2a3a"         # slate-700 — borders and dividers
  semantic-success: "#22c55e" # green-500
  semantic-error: "#ef4444"   # red-500
  semantic-warning: "#f97316" # orange-500
  status-open: "#10b981"      # emerald-500 — registration open stripe
  status-ongoing: "#3b82f6"   # blue-500 — ongoing stripe
  status-draft: "#8b5cf6"     # violet-500 — draft stripe
  gradient-cyan: "#00b4ff"    # brand-500
  gradient-violet: "#8b5cf6"  # violet-500

typography:
  display-lg:
    fontFamily: Barlow Condensed
    fontWeight: 700
    letterSpacing: -0.04em
    lineHeight: 1.0
  display-md:
    fontFamily: Barlow Condensed
    fontWeight: 700
    letterSpacing: -0.03em
    lineHeight: 1.1
  headline:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: 700
    letterSpacing: -0.02em
    lineHeight: 1.2
  body:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 400
    letterSpacing: -0.01em
    lineHeight: 1.5
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: 500
    letterSpacing: -0.01em
  caption:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: 500
    letterSpacing: 0.05em
    textTransform: uppercase
  button:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 500
    letterSpacing: -0.01em

rounded:
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  xxl: 20px
  pill: 9999px
  full: 9999px

spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
  section: 64px

components:
  button-primary:
    backgroundColor: "#00b4ff"
    textColor: "#ffffff"
    typography: button
    rounded: pill
    padding: 8px 16px
  button-secondary:
    backgroundColor: "#131927"
    textColor: "#f1f5f9"
    typography: button
    rounded: pill
    padding: 8px 16px
  card:
    backgroundColor: "#0d1220"
    borderColor: "#1e2a3a"
    rounded: xl
    padding: 16px
  card-elevated:
    backgroundColor: "#131927"
    borderColor: "#1e2a3a"
    rounded: xl
    padding: 16px
  input:
    backgroundColor: "#0d1220"
    borderColor: "#1e2a3a"
    textColor: "#f1f5f9"
    focusRing: "#00b4ff"
    rounded: lg
    padding: 8px 12px
  tournament-card:
    backgroundColor: "#0d1220"
    stripeWidth: 3px
    rounded: xl
    hoverShadow: "0 4px 24px rgba(0,0,0,0.5)"
    note: "Status color lives ONLY in the left 3px stripe. No tinted backgrounds."
  badge-primary:
    rounded: pill
    padding: 2px 8px
  badge-secondary:
    rounded: sm
    padding: 2px 8px
    note: "Secondary badges use transparent bg with colored border only."
  nav:
    backgroundColor: canvas
    height: 56px
    activeIndicator: "2px bottom border in accent color"
    note: "Active nav link = accent underline, not filled background."
---

## Overview

StrafeLab is a near-pure dark artboard. Every surface lives on `{colors.canvas}` or
one of two surface lifts. The only chromatic accent is `{colors.accent}` — reserved
exclusively for focus rings, active nav indicators, and hyperlinks. Status signals
(open/ongoing/draft) are communicated by a single 3px left stripe on cards, not by
tinting the card's entire background.

Typography is set in **Barlow Condensed** for display headings with aggressive
negative tracking, and **Inter** for all body text. Weight range is narrow (400–700);
hierarchy is driven by size and tracking, not weight extremes.

**Key Characteristics:**
- Pure dark canvas: `{colors.canvas}` is the surface for every page, section, and nav.
- One accent: `{colors.accent}` appears in at most 2 spots per screen. Never as a fill.
- Surface hierarchy replaces glow: canvas → surface-1 → surface-2. No box-shadow glows.
- Left stripe = the only status color on tournament cards.
- Pill buttons everywhere (`{rounded.pill}`).
- Tight negative letter-spacing on all headings.

## Colors

### Accent
- **Cyan** (`{colors.accent}`): Focus rings, active nav underline, hyperlinks, one CTA per
  screen. Never used as a background color or a card tint.

### Surfaces
- **Canvas** (`{colors.canvas}`): Page background. All sections start here.
- **Surface 1** (`{colors.surface-1}`): Default card background.
- **Surface 2** (`{colors.surface-2}`): Elevated card, selected tab, featured card.
- **Hairline** (`{colors.hairline}`): All borders and dividers — 1px, no opacity modifiers.

### Text
- **Ink** (`{colors.ink}`): All headings and primary body text.
- **Ink Muted** (`{colors.ink-muted}`): Labels, metadata, secondary descriptions.
  Hierarchy on dark canvas = ink vs ink-muted, not weight changes.

### Status Stripes (tournament cards only)
- Open: `{colors.status-open}` (emerald)
- Ongoing: `{colors.status-ongoing}` (blue)
- Draft: `{colors.status-draft}` (violet)
- Upcoming / Completed: slate

## Typography

| Token | Font | Size | Weight | Tracking | Use |
|---|---|---|---|---|---|
| `display-lg` | Barlow Condensed | responsive | 700 | -0.04em | Page heroes, section titles |
| `display-md` | Barlow Condensed | responsive | 700 | -0.03em | Card titles, sub-section headings |
| `headline` | Inter | 18px | 700 | -0.02em | Panel headings, modal titles |
| `body` | Inter | 14px | 400 | -0.01em | Default body text |
| `body-sm` | Inter | 12px | 500 | -0.01em | Labels, table cells, metadata |
| `caption` | Inter | 11px | 500 | +0.05em | UPPERCASE eyebrows, section labels |
| `button` | Inter | 14px | 500 | -0.01em | All button labels |

### Principles
- Negative letter-spacing on headings is non-negotiable. It is the brand voice.
- Body type stays at 400 weight; reach for 500 only for labels and captions.
- `caption` is always uppercase with positive tracking — opposite of display.

## Components

### Buttons
- **Primary** (`{components.button-primary}`): Cyan fill, white text, pill shape. One per
  primary action. No glow shadow.
- **Secondary** (`{components.button-secondary}`): Surface-2 fill, white text, pill shape.
  Used for secondary and ghost actions.
- Both use `{rounded.pill}` — no square or `rounded-lg` buttons anywhere in the product.

### Cards
- **Default** (`{components.card}`): Surface-1 background, hairline border, xl radius.
  No colored tints, no shadow glows.
- **Elevated** (`{components.card-elevated}`): Surface-2 background — one step up for
  featured content or selected states.
- Hover: subtle `box-shadow` depth lift only — no glow, no border color change to accent.

### Tournament Cards
- Left 3px stripe carries the status color.
- Card background is always flat surface-1 — no `bg-emerald-950/20` or similar tints.
- Activity panel (right column): progress bar is the one allowed glow element (small, subtle).

### Navigation
- Sticky top bar on canvas. Height 56px.
- Active link: `{colors.accent}` 2px bottom border (underline) — not a filled background.
- Buttons in nav are pill-shaped.

### Inputs
- Surface-1 background, hairline border, `{rounded.lg}` radius.
- Focus: `{colors.accent}` 1px ring — no background change.

## Do's and Don'ts

### Do
- Use `{colors.accent}` only for: focus rings, active nav underline, hyperlinks, primary CTA.
- Use surface-lift (surface-1 → surface-2) to signal elevation — not shadows or glows.
- Keep button shape as pill (`{rounded.pill}`) everywhere.
- Keep heading letter-spacing negative — it is the typographic identity.
- Use `{colors.ink-muted}` for all secondary text — never invent a third text color.
- Status signals on cards: left stripe only.

### Don't
- Don't tint card backgrounds with brand/status colors (`bg-brand-500/20`, `bg-emerald-950/20`).
- Don't add `box-shadow` glow effects (`0 0 24px rgba(0,180,255,...)`) to buttons or cards on hover.
- Don't use `{colors.accent}` as a card fill, section background, or decorative element.
- Don't square off buttons. Pill or full-circle only.
- Don't add a second chromatic accent. The system is monochrome + one cyan.
- Don't use an atmospheric grid or glow orb overlays on page backgrounds.
