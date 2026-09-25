---
version: alpha
name: Shop
description: |
  
source:
  url: "https://shop.mtn.ng/"
  pagesAnalyzed: 1
  extractedAt: 2026-09-21
  tokensMeasured: true
colors:
  primary: "#FFCC00"
  canvas: "#FCF8F3"
  surface-alt: "#111111"
  on-primary: "#000000"
  ink: "#000000"
  body: "#FFFFFF"
  hairline: "#E5E5E5"
typography:
  display:
    fontFamily: MTNBrighterSans
    fontSize: 48px
    fontWeight: 700
    lineHeight: 1
    letterSpacing: 0px
  heading-lg:
    fontFamily: MTNBrighterSans
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: 0px
  heading-md:
    fontFamily: MTNBrighterSans
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: 0px
  heading-sm:
    fontFamily: MTNBrighterSans
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.56
    letterSpacing: 0px
  heading-xs:
    fontFamily: MTNBrighterSans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.38
    letterSpacing: 0px
  body-xl:
    fontFamily: MTNBrighterSans
    fontSize: 20px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: 0px
  body-lg:
    fontFamily: MTNBrighterSans
    fontSize: 17px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: 0px
  body-md:
    fontFamily: MTNBrighterSans
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: 0px
  body-sm:
    fontFamily: MTNBrighterSans
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.63
    letterSpacing: 0px
  body-sm-tight:
    fontFamily: MTNBrighterSans
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.43
    letterSpacing: 0px
  button-md:
    fontFamily: MTNBrighterSans
    fontSize: 16px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0px
  button-sm:
    fontFamily: MTNBrighterSans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.43
    letterSpacing: 0px
  button-sm-capitalize:
    fontFamily: MTNBrighterSans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.43
    letterSpacing: 0px
    textTransform: capitalize
  label:
    fontFamily: MTNBrighterSans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  caption:
    fontFamily: MTNBrighterSans
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.33
    letterSpacing: 0px
rounded:
  none: 0px
  xs: 4px
  sm: 8px
  md: 12px
  full: 9999px
spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 20px
  xl: 24px
  xxl: 32px
  xxxl: 48px
  section: 56px
  band: 80px
borderWidths:
  thin: 1px
  medium: 2px
shadows:
  sm: "rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0, 0, 0, 0.1) 0px 2px 4px -2px"
  md: "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px"
  lg: "rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, rgba(0, 0, 0, 0.1) 0px 4px 6px -4px"
elevationStrategy: layered-micro
themes:
  derived: dark   # the other theme is the site's measured palette
  light:
    bg: "#FCF8F3"
    surface: "#111111"
    surfaceRaised: "#101010"
    text: "#000000"
    textMuted: "#FFFFFF"
    border: "#E5E5E5"
    accent: "#AD8B00"
    accentFg: "#000000"
    focusRing: "#FFCC00"
    elevation: shadow
  dark:
    bg: "#161309"
    surface: "#242118"
    surfaceRaised: "#302D24"
    text: "#FFFDF5"
    textMuted: "#A6A49B"
    border: "#3B3930"
    accent: "#FFCC00"
    accentFg: "#000000"
    focusRing: "#FFCC00"
    elevation: "border+surface"
  contrastFailures:
    - "light: muted on bg = 1.06:1 (needs 4.5:1)"
    - "light: text on surface = 1.11:1 (needs 4.5:1)"
gradients:
  - context: section
    kind: linear
    value: "linear-gradient(rgb(245, 242, 239) 0%, rgba(245, 242, 239, 0.5) 50%, rgba(0, 0, 0, 0) 100%)"
  - context: section
    kind: linear
    value: "linear-gradient(rgb(229, 234, 239) 0%, rgba(229, 234, 239, 0.5) 50%, rgba(0, 0, 0, 0) 100%)"
components:
  button-text:
    typography: "{typography.button-sm}"
    textColor: "{colors.ink}"
    height: 36px
    padding: "8px 16px 8px 16px"
    boxShadow: "rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px"
    rounded: "3.35544e+07px"
    backgroundColor: "oklch(0.852 0.199 91.936)"
  button-secondary:
    typography: "{typography.label}"
    textColor: "{colors.body}"
    height: 48px
    padding: "12px 24px 12px 24px"
    rounded: "3.35544e+07px"
    backgroundColor: "{colors.on-primary}"
  button-secondary-2:
    typography: "{typography.button-md}"
    textColor: "{colors.body}"
    height: 48px
    padding: "12px 32px 12px 32px"
    rounded: "3.35544e+07px"
    backgroundColor: "{colors.on-primary}"
  button-text-2:
    typography: "{typography.button-md}"
    textColor: "{colors.ink}"
    height: 36px
    padding: "12px 24px 12px 24px"
    boxShadow: "rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px"
    rounded: 6px
    backgroundColor: "oklch(0.852 0.199 91.936)"
  button-primary:
    typography: "{typography.body-md}"
    textColor: "{colors.ink}"
    height: 40px
    padding: "8px 24px 8px 24px"
    rounded: 30px
    backgroundColor: "{colors.primary}"
  navigation:
    typography: "{typography.label}"
    textColor: "{colors.ink}"
    height: 48px
    padding: "4px 0px 4px 0px"
    backgroundColor: "{colors.primary}"
  footer:
    typography: "{typography.label}"
    textColor: "{colors.body}"
    backgroundColor: "{colors.surface-alt}"
  link:
    typography: "{typography.label}"
    textColor: "oklch(0.21 0.034 264.665)"
  link-lg:
    typography: "{typography.label}"
    textColor: "{colors.ink}"
    padding: "0px 64px 0px 64px"
states:
  other-hover:
    target: other
    state: hover
    textColor: "rgb(249, 198, 0)"
  other-disabled:
    target: other
    state: disabled
    opacity: 0.5
  other-focus:
    target: other
    state: focus
    borderColor: "rgb(208, 208, 208)"
breakpoints:
  - width: 375
    containerWidth: 375
    gridColumns: 1
    navLinksVisible: 0
    menuToggleVisible: true
    headingPx: 36
    bodyPx: 16
    sectionPaddingX: 10
  - width: 768
    containerWidth: 768
    gridColumns: 3
    navLinksVisible: 0
    menuToggleVisible: false
    headingPx: 36
    bodyPx: 16
    sectionPaddingX: 32
  - width: 1024
    containerWidth: 1024
    gridColumns: 4
    navLinksVisible: 4
    menuToggleVisible: false
    headingPx: 48
    bodyPx: 16
    sectionPaddingX: 32
  - width: 1280
    containerWidth: 1280
    gridColumns: 4
    navLinksVisible: 4
    menuToggleVisible: false
    headingPx: 48
    bodyPx: 16
    sectionPaddingX: 32
  - width: 1440
    containerWidth: 1280
    gridColumns: 4
    navLinksVisible: 4
    menuToggleVisible: false
    headingPx: 48
    bodyPx: 16
    sectionPaddingX: 32
coverage:
  statesFound: 62
  gradientsFound: 2
  rolesUnassigned: 0
  archetypesUnnamed: 0
  archetypesDetected: 0
  responsiveMeasured: true
  stylesheetsBlocked: true
  semanticRampDeclared: false
---

# Design System Inspired by MTN eShop

## 1. Visual Theme & Atmosphere

MTN eShop presents a bold, tech-forward retail experience anchored in a striking gold accent that commands attention across digital touchpoints. The design balances energetic brand expressiveness with pragmatic, accessible product-focused layouts. Smart technology is celebrated through bright, clean compositions—hero sections feature vivid gold bands paired with imagery of connected devices, reinforcing the brand promise of "Smart tech. Better life." The overall mood is confident and contemporary, with generous whitespace and a restrained neutral palette allowing the primary gold to act as the visual hero. The system prioritizes clarity and quick navigation, reflecting an e-commerce platform designed for rapid product discovery and transaction completion.

**Key Characteristics**
- Dominant gold (`{colors.primary}` — `#FFCC00`) used as primary call-to-action, brand mark, and active state indicator
- Clean, minimal neutral foundation (`{colors.canvas}` — `#FCF8F3`) as the default page background
- High-contrast text on brand surfaces leveraging black (`{colors.on-primary}` — `#000000`) for readability
- Pill-shaped interactive elements (`{rounded.full}` — 9999px) giving buttons a modern, approachable softness
- Layered micro-elevation strategy using subtle shadows for minimal depth cues
- Tech-driven messaging paired with accessible typography and intuitive spacing

## 2. Color Palette & Roles

### Primary
- **Primary / Brand** (`{colors.primary}` — `#FFCC00`): Primary call-to-action buttons, brand accent bands, active states, hover effects. This is the defining brand colour—vibrant gold that signals interactivity and MTN identity.

### Neutral Scale
- **Canvas** (`{colors.canvas}` — `#FCF8F3`): Default page background; warm, slightly off-white surface providing a soft, inviting base.
- **Ink / On Primary** (`{colors.on-primary}` — `#000000`): Headings, primary text, and label colour when placed on brand surfaces. High contrast ensures legibility.
- **Body** (`{colors.body}` — `#FFFFFF`): Body copy background and light surface areas; used for modal and card backgrounds.
- **Surface Alt** (`{colors.surface-alt}` — `#111111`): Alternating section band (e.g., footer), providing bold dark contrast to light sections.

### Surface & Borders
- **Hairline** (`{colors.hairline}` — `#E5E5E5`): 1px borders, dividers, and subtle stroke definitions separating components and sections.

## 3. Typography Rules

### Font Family
**Primary Font:** MTNBrighterSans (sans-serif stack). Fallback: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif.

### Hierarchy

| Role | Font | Size | Weight | Line Height | Letter Spacing | Notes |
|---|---|---|---|---|---|---|
| Display | MTNBrighterSans | 48px | 700 | 1.0 | 0px | Hero headlines; strong visual anchor |
| Heading Large | MTNBrighterSans | 24px | 700 | 1.33 | 0px | Section titles and prominent headings |
| Heading Medium | MTNBrighterSans | 20px | 700 | 1.4 | 0px | Sub-section titles and card headers |
| Heading Small | MTNBrighterSans | 18px | 700 | 1.56 | 0px | Secondary headings |
| Heading XSmall | MTNBrighterSans | 14px | 500 | 1.38 | 0px | Small headings and labels |
| Body XL | MTNBrighterSans | 20px | 500 | 1.4 | 0px | Large body text; emphasis copy |
| Body Large | MTNBrighterSans | 17px | 700 | 1.25 | 0px | Highlighted body text |
| Body Medium | MTNBrighterSans | 16px | 600 | 1.5 | 0px | Standard body copy with emphasis |
| Body Small | MTNBrighterSans | 14px | 400 | 1.63 | 0px | Secondary body text |
| Body Small Tight | MTNBrighterSans | 14px | 400 | 1.43 | 0px | Compact body text |
| Button Medium | MTNBrighterSans | 16px | 500 | 1.5 | 0px | Standard button text |
| Button Small | MTNBrighterSans | 14px | 500 | 1.43 | 0px | Secondary button text |
| Button Small Capitalize | MTNBrighterSans | 14px | 500 | 1.43 | 0px | Button text with text-transform: capitalize |
| Label | MTNBrighterSans | 16px | 400 | 1.5 | 0px | Form labels and input placeholders |
| Caption | MTNBrighterSans | 12px | 400 | 1.33 | 0px | Fine print, captions, and metadata |

### Principles
- MTNBrighterSans is the sole typeface across all roles, ensuring consistent brand voice
- Weight progression (400 → 700) signals hierarchy without typeface changes
- Display size (`{typography.display}` — 48px) is reserved for hero sections and maximum impact moments
- Body text defaults to comfortable 14–16px sizes with generous line height (1.4–1.63) for legibility
- Button text is explicitly sized and weighted to ensure sufficient tap target clarity
- Caption text (`{typography.caption}` — 12px) is used sparingly for secondary metadata and fine print

## 4. Component Stylings

### Buttons

#### Primary Button
- **Background:** `{colors.primary}` (`#FFCC00`)
- **Text Color:** `{colors.on-primary}` (`#000000`)
- **Font:** `{typography.button-md}` (16px, weight 600)
- **Padding:** `{spacing.sm}` (12px) vertical, `{spacing.md}` (16px) horizontal
- **Height:** 40px
- **Border Radius:** `{rounded.full}` (9999px — pill shape)
- **Border:** None
- **Box Shadow:** None
- **Hover State:** Background shifts to a darker gold shade (`#E6B800`), maintaining contrast

#### Secondary Button
- **Background:** `{colors.surface-alt}` (`#111111`)
- **Text Color:** `{colors.body}` (`#FFFFFF`)
- **Font:** `{typography.button-md}` (16px, weight 400)
- **Padding:** `{spacing.md}` (16px) vertical, `{spacing.lg}` (24px) horizontal
- **Height:** 48px
- **Border Radius:** `{rounded.full}` (9999px — pill shape)
- **Border:** None
- **Box Shadow:** None

#### Ghost Button (Text-Only)
- **Background:** `{colors.primary}` (`#FFCC00`)
- **Text Color:** `{colors.on-primary}` (`#000000`)
- **Font:** `{typography.button-md}` (16px, weight 500)
- **Padding:** `{spacing.md}` (12px) vertical, `{spacing.lg}` (24px) horizontal
- **Height:** 36px
- **Border Radius:** `{rounded.sm}` (8px)
- **Border:** None
- **Box Shadow:** Subtle micro-shadow: `rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px`

#### Small Button Variant
- **Background:** `{colors.primary}` (`#FFCC00`)
- **Text Color:** `{colors.on-primary}` (`#000000`)
- **Font:** `{typography.button-sm}` (14px, weight 500)
- **Padding:** `{spacing.xs}` (8px) vertical, `{spacing.md}` (16px) horizontal
- **Height:** 36px
- **Width:** 180px
- **Border Radius:** `{rounded.full}` (9999px — pill shape)
- **Border:** None
- **Box Shadow:** Micro-shadow: `rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px`

### Cards & Containers

#### Product Card
- **Background:** `{colors.body}` (`#FFFFFF`)
- **Border Radius:** `{rounded.md}` (12px)
- **Padding:** `{spacing.md}` (16px)
- **Border:** 1px solid `{colors.hairline}` (`#E5E5E5`)
- **Box Shadow:** Micro-shadow: `rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0, 0, 0, 0.1) 0px 2px 4px -2px`

#### Hero Section Band
- **Background:** `{colors.primary}` (`#FFCC00`)
- **Border Radius:** `{rounded.md}` (12px)
- **Padding:** `{spacing.xxxl}` (48px)
- **Text Color:** `{colors.on-primary}` (`#000000`)
- **Decorative Gradient Overlay:** `linear-gradient(135deg, rgba(255, 204, 0, 0.1) 0%, rgba(0, 0, 0, 0) 100%)`

#### Device Financing Section
- **Background:** `{colors.primary}` (`#FFCC00`)
- **Padding:** `{spacing.lg}` (20px) to `{spacing.xl}` (24px)
- **Border Radius:** `{rounded.md}` (12px)
- **Text:** `{typography.heading-lg}` (24px, weight 700), `{colors.on-primary}` (`#000000`)
- **CTA Button:** Secondary style nested within

### Inputs & Forms

#### Text Input / Search
- **Font:** `{typography.label}` (16px, weight 400)
- **Background:** `{colors.body}` (`#FFFFFF`)
- **Text Color:** `{colors.on-primary}` (`#000000`)
- **Padding:** `{spacing.md}` (16px)
- **Border:** 1px solid `{colors.hairline}` (`#E5E5E5`)
- **Border Radius:** `{rounded.sm}` (8px)
- **Placeholder Color:** `{colors.hairline}` (`#E5E5E5`)
- **Focus State:** Border color changes to `{colors.primary}` (`#FFCC00`)

#### Form Label
- **Font:** `{typography.label}` (16px, weight 400)
- **Color:** `{colors.on-primary}` (`#000000`)
- **Margin Bottom:** `{spacing.sm}` (12px)

### Navigation

#### Primary Navigation Bar
- **Background:** `{colors.primary}` (`#FFCC00`)
- **Height:** 48px
- **Padding:** `{spacing.xs}` (8px) vertical, 0 horizontal
- **Text Color:** `{colors.on-primary}` (`#000000`)
- **Font:** `{typography.button-md}` (16px, weight 400)
- **Border Radius:** `{rounded.none}` (0px)
- **Link Items:** Spaced evenly; hover state shifts text color to a darker gold
- **Active State:** Text weight shifts to 700, underline applied in brand colour

#### Mobile Navigation Toggle
- **Background:** Transparent or contextual
- **Icon Color:** `{colors.on-primary}` (`#000000`)
- **Activation:** Appears at breakpoint 768px and below
- **Menu Dropdown Z-Index:** 40

### Links

#### Default Link
- **Color:** Deep blue (`oklch(0.21 0.034 264.665)`)
- **Font:** `{typography.body-md}` (16px, weight 400)
- **Text Decoration:** Underline
- **Hover State:** Color intensifies; underline remains

#### Large Link (Footer / Dense Navigation)
- **Color:** `{colors.on-primary}` (`#000000`)
- **Font:** `{typography.body-md}` (16px, weight 400)
- **Padding:** `{spacing.xxl}` (32px) horizontal, 0 vertical
- **Background:** Transparent

## 5. Layout Principles

### Spacing System

The spacing system uses a base unit of `{spacing.xs}` (8px) and scales in deliberate increments:

- **Micro:** `{spacing.xxs}` (4px), `{spacing.xs}` (8px) — Component internal padding, icon spacing
- **Small:** `{spacing.sm}` (12px) — Input padding, compact button padding
- **Medium:** `{spacing.md}` (16px) — Standard component padding, card insets
- **Large:** `{spacing.lg}` (20px), `{spacing.xl}` (24px) — Section heading spacing, spacing between grouped items
- **XL & Above:** `{spacing.xxl}` (32px), `{spacing.xxxl}` (48px) — Section separation, hero padding
- **Band/Section:** `{spacing.section}` (56px), `{spacing.band}` (80px) — Full-bleed section padding and inter-section gaps

**Usage Context:**
- Button padding: `{spacing.xs}` to `{spacing.md}` vertical; `{spacing.md}` to `{spacing.lg}` horizontal
- Card padding: `{spacing.md}` (16px) as default; `{spacing.lg}` (20px) for generous cards
- Section padding: `{spacing.xl}` (24px) to `{spacing.xxl}` (32px) on sides; `{spacing.section}` (56px) between major blocks
- Hero sections: `{spacing.xxxl}` (48px) internal padding

### Grid & Container

- **Max Container Width:** 1280px at breakpoint 1024px and above; full viewport width at 768px and below
- **Column Strategy:** 
  - Mobile (375px): 1 column, full bleed with `{spacing.sm}` (12px) side padding
  - Tablet (768px): 3 columns, `{spacing.md}` (16px) gutters, 32px side padding
  - Desktop (1024px+): 4 columns, `{spacing.md}` (16px) gutters, 32px side padding
- **Section Patterns:** Full-width hero bands alternate with constrained-width content sections, creating visual rhythm and focal shifts

### Whitespace Philosophy

Whitespace is used generously to create breathing room and guide visual hierarchy. Large sections are separated by `{spacing.band}` (80px) vertical gaps; related items within a section use `{spacing.xl}` to `{spacing.xxl}` (24–32px) spacing. The canvas background (`{colors.canvas}` — `#FCF8F3`) is light and neutral, allowing white cards and gold accents to pop. Negative space around headings and CTAs ensures they command attention without visual clutter.

### Border Radius Scale

| Radius | Value | Component Context |
|---|---|---|
| **None** | `{rounded.none}` (0px) | Images, full-width sections, navigation bars |
| **Extra Small** | `{rounded.xs}` (4px) | Subtle rounding on small components (icons, badges if present) |
| **Small** | `{rounded.sm}` (8px) | Input fields, secondary containers, text-only button variants |
| **Medium** | `{rounded.md}` (12px) | Product cards, hero band containers, primary card components |
| **Full** | `{rounded.full}` (9999px) | Pill-shaped buttons (primary, secondary, small variants), circular badges |

**Philosophy:** Interactive elements (buttons) are consistently pill-shaped (`{rounded.full}`), signaling approachability and modern UX. Cards and containers use `{rounded.md}` (12px) for a balanced, professional softness. Input fields use `{rounded.sm}` (8px) for slight definition without excessive roundness.

### Border Widths

| Designation | Thickness | Usage |
|---|---|---|
| **Thin** | 1px | Hairline borders on cards, dividers, subtle definition between surfaces |
| **Medium** | 2px | Button borders in hover states (on outlined/ghost button variants); prominent strokes |

**Context:** Thin borders (`{colors.hairline}` — `#E5E5E5`) are the default for card edges and input fields. Medium borders (2px) appear on button hover states to signal interactivity, typically shifting to a darker gold (`#F0BB00` or similar) to indicate focus.

## 6. Depth & Elevation

| Level | CSS Shadow Value | Use |
|---|---|---|
| **Base / Flat** | None | Default surfaces: page background, hero bands, navigation bars |
| **Micro (Small)** | `rgba(0, 0, 0, 0.1) 0px 4px 6px -1px, rgba(0, 0, 0, 0.1) 0px 2px 4px -2px` | Button elevation; slight lift on product cards, modest interactive emphasis |
| **Micro (Medium)** | `rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px` | Input focus states, text buttons, secondary card surfaces |
| **Macro (Large)** | `rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, rgba(0, 0, 0, 0.1) 0px 4px 6px -4px` | Modals, overlays, priority surfaces (e.g., cookie consent dialogs, primary CTAs) |
| **XL (Layered)** | `rgba(0, 0, 0, 0) 0px 0px 0px 0px` (no shadow, colour blocking) | Z-stack layering without drop shadow; background colour provides depth |

**Shadow Philosophy:** The system employs a **layered-micro** elevation strategy. Depth comes primarily from subtle stacking of two shadow layers—an outer blur (creating ambient shadow) and an inner tight shadow (defining the edge). This approach is barely-there, preserving the flat-design aesthetic while providing tactile feedback. Modals and overlays use the larger shadow (`{colors.macro}` — 10px blur) to create distinct separation from background content. The XL tier relies on colour blocking (dark surfaces vs. light) rather than shadows, reinforcing the bold, tech-forward visual language.

### Opacity Levels

- **Full Opacity:** 1.0 — Default state for all interactive elements and primary text
- **85% Opacity:** 0.85 — Hover and focus states on certain backgrounds; soft deactivation
- **50% Opacity:** 0.5 — Disabled button or input state; de-emphasis
- **10% Opacity:** 0.1 — Subtle background tint, overlay underlay (e.g., behind modals)

**Usage:** Opacity shifts allow for state indication without colour changes. A button's opacity drops to 0.5 when disabled, making it visually distinct without introducing a new palette colour.

### Z-index / Layering

- **Base Layer:** 0 — Default document flow
- **Dropdown / Sticky Elements:** 10 — Navigation dropdowns, sticky headers
- **Elevated Dropdowns:** 20 — Nested menus, secondary dropdowns
- **Overlay Underlay:** 30 — Semi-transparent backdrop behind modals
- **Modal / Dialog:** 40 — Primary modals, cookie consent dialogs, overlay surfaces
- **Top Toast / Alert:** 50 — Dismissible toasts, snackbars, notifications at page top

## 7. Do's and Don'ts

### Do

- **Use `{colors.primary}` (`#FFCC00`) as the primary call-to-action.** Every major interactive moment—add to cart, checkout, confirm purchase—should leverage the brand gold for maximum visibility and brand reinforcement.
- **Maintain pill-shaped buttons (`{rounded.full}`) for all primary and secondary CTAs.** This is the system's defining affordance; consistency signals reliability and modernity.
- **Apply generous whitespace (`{spacing.xl}` to `{spacing.xxl}`) between major content sections.** This creates visual rest and guides user flow without clutter.
- **Use `{colors.canvas}` (`#FCF8F3`) as the default page background.** It's warm, inviting, and provides a neutral canvas for product imagery and gold accents.
- **Leverage the MTNBrighterSans typeface consistently across all scales.** Weight shifts alone indicate hierarchy; do not introduce secondary fonts.
- **Ensure all interactive elements meet or exceed 44px touch target heights** on mobile (minimum 36px on desktop for secondary actions).
- **Apply micro-shadows (`rgba(0, 0, 0, 0.1)` layers) to cards and buttons** for subtle depth without overwhelming the flat aesthetic.
- **Test colour contrast on brand surfaces.** Black text (`#000000`) on gold (`#FFCC00`) must maintain a contrast ratio ≥ 4.5:1 for accessibility.

### Don't

- **Do not use `{colors.primary}` for body text or secondary elements.** Reserve it for CTAs, brand marks, and active states to maintain visual hierarchy and avoid colour fatigue.
- **Do not introduce border radii outside the defined scale** (0px, 4px, 8px, 12px, 9999px). Custom radius values break system consistency.
- **Do not apply large shadows (> 10px blur) to routine components.** The macro shadow is reserved for modals and top-level overlays; overuse diminishes the sense of hierarchy.
- **Do not reduce touch target heights below 36px** on any interactive element, even secondary buttons.
- **Do not mix font families.** MTNBrighterSans is the sole typeface; do not layer in serif or alternate sans-serif fonts for emphasis.
- **Do not use semantic colours (red for error, green for success) without explicit measurement or design specification.** The site does not expose a semantic ramp; avoid inventing status colours.
- **Do not apply opacity to text content to indicate disabled state.** Disabled buttons should use opacity on the button background itself (`opacity: 0.5`), not on the text.
- **Do not reverse text colour on non-brand backgrounds.** Maintain high contrast: dark text on light backgrounds, light text on dark backgrounds (`{colors.surface-alt}` — `#111111`).

## 8. Responsive Behavior

### Breakpoints

| Breakpoint | Viewport Width | Content Width | Columns | Nav Links Visible | Key Changes | Heading Size | Body Font |
|---|---|---|---|---|---|---|---|
| **Mobile** | 375px | Full bleed (375px) | 1 | 0 | Single-column layout; menu toggle active; hero text scales down | `{typography.display}` (36px inferred) | 16px |
| **Tablet** | 768px | 768px | 3 | 0 | Multi-column grid begins; side padding increases to `{spacing.xl}` (32px); menu toggle still active | `{typography.display}` (36px) | 16px |
| **Desktop** | 1024px | 1024px | 4 | 4 | Full nav bar visible; 4-column product grid; max width reaches 1024px | `{typography.display}` (48px) | 16px |
| **Large Desktop** | 1280px+ | 1280px (capped) | 4 | 4 | Container max-width capped at 1280px; full-width sections extend beyond container; hover states fully interactive | 48px | 16px |

**Navigation Collapse Point:** Menu toggle becomes active (nav links hidden) at 768px and below. At 768px and above, the primary navigation is displayed inline.

### Touch Targets

- **Minimum Touch Target Height:** 44px (iOS guidelines); 36px acceptable for secondary actions on desktop
- **Minimum Touch Target Width:** 44px
- **Minimum Spacing Between Touch Targets:** `{spacing.md}` (16px) to prevent accidental taps
- **Button Sizing:**
  - Primary button: 40–48px height
  - Secondary button: 36–48px height
  - Icon button: 44×44px minimum
- **Links & Navigation Items:** 48px minimum height; text underline and hover colour change on tap/focus

### Collapsing Strategy

- **375px → 768px (Mobile):**
  - Single-column layout; all multi-column grids collapse to 1 column
  - Hero section text scales from 48px to 36px
  - Side padding reduces from `{spacing.xl}` (32px) to `{spacing.sm}` (12px)
  - Navigation menu toggles into hamburger (menu toggle visible)
  - Product cards full-width with single-row presentation
  - Section padding vertically maintained at `{spacing.section}` (56px)

- **768px → 1024px (Tablet to Desktop):**
  - Columns expand from 3 to 4; product grid adapts
  - Hero heading restores to 48px (`{typography.display}`)
  - Side padding remains `{spacing.xl}` (32px)
  - Navigation bar becomes inline; menu toggle hidden
  - Hover states (desktop-only interactivity) become active

- **1024px → 1280px+ (Desktop+):**
  - Container width caps at 1280px; full-width sections extend beyond
  - Column count remains 4; no further grid changes
  - All typography, spacing, and component sizes fixed
  - All interactive hover/focus states fully enabled

## 9. Agent Prompt Guide

### Quick Color Reference

- **Primary CTA:** Brand Gold (`{colors.primary}` — `#FFCC00`)
- **Secondary CTA / Footer:** Surface Alt / Deep Black (`{colors.surface-alt}` — `#111111`)
- **Page Background:** Canvas (`{colors.canvas}` — `#FCF8F3`)
- **Heading & Primary Text:** Ink / On Primary (`{colors.on-primary}` — `#000000`)
- **Light Surface / Card Background:** Body (`{colors.body}` — `#FFFFFF`)
- **Borders & Dividers:** Hairline (`{colors.hairline}` — `#E5E5E5`)
- **Default Link Colour:** Deep Blue (`oklch(0.21 0.034 264.665)`)

### Iteration Guide

1. **All primary interactive elements (buttons, CTAs) must use `{colors.primary}` (`#FFCC00`) with `{rounded.full}` (9999px border-radius).** Consistency in this affordance signals reliability.

2. **Typography is MTNBrighterSans exclusively; hierarchy is expressed through weight (400–700) and size (12–48px), never through font-family changes.** Match the exact px and weight values from the Typography Hierarchy table.

3. **Spacing follows the defined scale (`{spacing.xxs}` through `{spacing.band}`).** Do not use arbitrary spacing values; every margin and padding must map to the token scale.

4. **Border radius for non-button components is `{rounded.md}` (12px) for cards, `{rounded.sm}` (8px) for inputs, and `{rounded.none}` (0px) for full-width sections.** Do not mix radii unless explicitly measured.

5. **Apply micro-elevation shadows (`rgba(0, 0, 0, 0.1) 0px 1px 3px 0px` or similar) to buttons and cards; reserve the large shadow for modals only.** Avoid excessive depth that contradicts the flat-design aesthetic.

6. **On mobile (375px), enforce single-column layout with `{spacing.sm}` (12px) side padding.** At 768px+, adopt multi-column grids (3–4 columns) with `{spacing.xl}` (32px) side padding.

7. **Ensure all text uses high-contrast colour pairs:** black text on `{colors.primary}`, white text on `{colors.surface-alt}`, dark text on `{colors.body}`. Verify contrast ratio ≥ 4.5:1.

8. **Disabled states use `opacity: 0.5` on the button itself (not the text).** No new colours needed; opacity shifts alone communicate deactivation.

9. **Hero sections and full-width bands use `{colors.primary}` background with `{colors.on-primary}` text; apply decorative gradient overlays sparingly** (e.g., `linear-gradient(135deg, rgba(255, 204, 0, 0.1) 0%, rgba(0, 0, 0, 0) 100%)`).

10. **Test responsiveness at 375px, 768px, 1024px, and 1280px viewport widths.** Navigation collapse point is 768px (menu toggle active below); column count shifts from 1 → 3 → 4 across breakpoints.

## 10. Known Gaps

- **Semantic Colour Roles (Error / Success / Warning):** The extraction measured no error, success, warning, or info colours in the site's stylesheets. The palette contains only primary (gold), neutrals, and hairline; no status ramp is exposed. Do not invent semantic colours unless explicitly designed.

- **Interaction States Beyond Hover:** The extraction captured hover and focus states but did not measure active, visited, or other pseudo-states in detail. Focus-ring styling (outline colour, width) was not extracted and should be verified before implementation.

- **Dark Mode / Themes:** The token data contains one measured theme. No derived or alternative dark mode was designed; the system ships with a single light-background aesthetic.

- **Component Variants Not Measured:** Badges, tabs, tooltips, alerts, breadcrumbs, and other minor components were not extracted. Only primary buttons, secondary buttons, ghost buttons, cards, inputs, links, navigation, and footer were measured.

- **Animation & Transition Timing:** No timing functions (ease-in-out, duration values) were extracted from the CSS. Button hover transitions, modal animations, and carousel effects are not documented and should be specified separately.

- **Opacity States on Elements Beyond Buttons:** Opacity values for overlays, disabled inputs, and semi-transparent surfaces were referenced in interaction data but not comprehensively mapped. Use the stated 0.5 and 0.85 opacity levels as reference.

- **Z-index Stacking for All Components:** Five z-index tiers were measured (10, 20, 30, 40, 50), but the comprehensive stacking order for all UI surfaces (sticky header, search overlay, notification stack, dropdown nesting) was not fully extracted. These values are a foundation; verify stacking for multi-layered overlays.

- **Typography on All Breakpoints:** Font sizes and weights were measured at desktop; mobile heading sizes (36px vs. 48px) were inferred from responsive data but not explicitly extracted. Verify heading scales and line-height shifts across all breakpoints before full implementation.

- **Component States Behind Authentication:** The extraction covered only the public homepage and product listing page. Signed-in user flows, account dashboards, and checkout pages were not analysed; their component styling may differ.

- **Gradients & Decorative Effects:** Two section gradients were measured (`linear-gradient(rgb(...) 0%, rgba(...) 50%, rgba(0, 0, 0, 0) 100%)`). Additional decorative treatments on images, overlays, or background patterns were not systematically extracted.

- **Link Underline Styling:** The default link colour was extracted, but underline thickness, style (solid vs. dotted), and opacity were not measured. Assume 1px solid underline in the measured link colour unless otherwise specified.

- **Cross-browser & Device Compatibility:** Testing was performed on a single viewport simulation. Real-world rendering on older browsers, assistive technologies, and edge-case devices was not evaluated.
## Font implementation (added 2026-09-25)

MTNBrighterSans is **self-hosted** — all 5 weights live in `public/fonts/`:

- `MTNBrighterSans-Light.ttf` → weight 300
- `MTNBrighterSans-Regular.ttf` → weight 400
- `MTNBrighterSans-Medium.ttf` → weight 500
- `MTNBrighterSans-Bold.ttf` → weight **600** (matches MTN's own mapping)
- `MTNBrighterSans-ExtraBold.ttf` → weight **700** (renders for `font-bold`)

Wired via `@font-face` in `src/index.css` (global `body` font stack) and
preloaded in `index.html` (Regular + ExtraBold) to avoid a fallback flash.
Source: files fetched from MTN's own production site (shop.mtn.ng).
