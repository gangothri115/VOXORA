---
name: "VOXORA Design System"
description: "Intelligent, privacy-focused, ultra-low-bandwidth voice communication design system supporting light and dark modes."
---

## Overview

VOXORA is an AI-powered, privacy-focused, ultra-low-bandwidth voice communication platform built around three core principles: minimum internet consumption, maximum understandable voice quality, and privacy-focused communication. The design language is **Corporate / Modern** paired with **Minimalism**—calm, trustworthy, futuristic, and stripped of visual clutter. Surfaces use deep navy and crisp slate in dark mode and airy cool-slate in light mode, punctuated by Electric Blue and Teal accents reserved strictly for primary actions, live voice telemetry, and network state indicators. Excessive gradients, neon glow blobs, and decorative animations are explicitly avoided.

## Colors

The palette anchors on VOXORA's brand Electric Blue (`#527BFF`) and Teal (`#35D6C3`) over Deep Navy (`#101827`) and Dark Background (`#0B1220`) in dark mode, or Light Background (`#F5F7FB`) and White (`#FFFFFF`) in light mode. Four semantic network-quality tokens (`status-excellent`, `status-good`, `status-weak`, `status-very-weak`) communicate real-time WebRTC link health and are always paired with text labels and icons.

```yaml
colors:
  electric-blue: "#527BFF"
  teal: "#35D6C3"
  deep-navy: "#101827"
  status-excellent: "#10B981"
  status-good: "#527BFF"
  status-weak: "#F59E0B"
  status-very-weak: "#EF4444"
  light:
    primary: "#1C50D4"
    on-primary: "#FFFFFF"
    primary-container: "#3F6AEE"
    on-primary-container: "#FFFBFF"
    secondary: "#006A60"
    on-secondary: "#FFFFFF"
    secondary-container: "#61F6E2"
    on-secondary-container: "#006F64"
    tertiary: "#924700"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#B75B00"
    on-tertiary-container: "#FFFBFF"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F5F7FB"
    on-background: "#101827"
    surface: "#F5F7FB"
    surface-dim: "#D2DAEF"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F1F3FF"
    surface-container: "#E8EEFF"
    surface-container-high: "#E0E8FD"
    surface-container-highest: "#DBE2F8"
    on-surface: "#101827"
    surface-variant: "#E0E1F3"
    on-surface-variant: "#434654"
    outline: "#6F7180"
    outline-variant: "#C4C5D7"
    inverse-surface: "#293041"
    inverse-on-surface: "#ECF0FF"
    inverse-primary: "#B6C4FF"
  dark:
    primary: "#B6C4FF"
    on-primary: "#00277F"
    primary-container: "#527BFF"
    on-primary-container: "#1D1D1D"
    secondary: "#35D6C3"
    on-secondary: "#003731"
    secondary-container: "#00C3B1"
    on-secondary-container: "#004A43"
    tertiary: "#FFB786"
    on-tertiary: "#502400"
    tertiary-container: "#DF7414"
    on-tertiary-container: "#321400"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#0B1220"
    on-background: "#DBE2F8"
    surface: "#0B1220"
    surface-dim: "#0B1220"
    surface-bright: "#31394A"
    surface-container-lowest: "#060E1D"
    surface-container-low: "#101827"
    surface-container: "#18202F"
    surface-container-high: "#222A3A"
    surface-container-highest: "#2D3545"
    on-surface: "#DBE2F8"
    surface-variant: "#434654"
    on-surface-variant: "#C4C5D7"
    outline: "#8D90A0"
    outline-variant: "#434654"
    inverse-surface: "#DBE2F8"
    inverse-on-surface: "#293041"
    inverse-primary: "#1C50D4"
```

## Typography

**Sora** provides geometric precision for display and section headings, **Ubuntu** delivers clean legibility for interface copy and controls, and **Ubuntu Sans Mono** renders bitrates, RTT, packet loss, jitter, and data-consumption telemetry with `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Sora"
    fontSize: 48px
    fontWeight: 700
    lineHeight: 56px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Sora"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.5px
  display-md:
    fontFamily: "Sora"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.5px
  display-md-mobile:
    fontFamily: "Sora"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Sora"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Sora"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Sora"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Ubuntu"
    fontSize: 16px
    fontWeight: 500
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Ubuntu"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Ubuntu"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Ubuntu"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Ubuntu"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Ubuntu"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Ubuntu"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.25px
  mono-md:
    fontFamily: "Ubuntu Sans Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Ubuntu Sans Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The application uses a **Fixed-Max-Width Grid** (1280px max width) for the marketing landing page and a **Fluid 12-Column App Shell** with a persistent 256px left sidebar for authenticated workspace views on desktop (`lg:`), collapsing to a compact top bar and bottom navigation bar on mobile (`< 768px`). All spacing adheres to a strict 8px base rhythm with 4px half-steps for micro-alignment.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on **tonal surface layering** (`surface` → `surface-container-low` → `surface-container`) paired with crisp 1px `outline-variant` borders. Heavy drop shadows, glassmorphism blurs, and glowing halos are avoided so telemetry and controls remain legible on any display.

## Shapes

Cards, panels, and inputs use clean, technical corner radii. Interactive pills and status indicators use full rounding to distinguish live states from structural containers.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is restrained and purposeful—focused on immediate tactile feedback for call controls and smooth state transitions for network quality changes. Voice activity waveforms animate opacity and scale smoothly without layout shift, and all motion honors `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Clear, technically honest, and calm. State network conditions and privacy boundaries plainly (e.g., "Your network is weak. Voxora has activated low-bandwidth optimization."). Never overpromise unimplemented cellular/SIM integrations or invent telemetry.
- **Capitalisation:** Sentence case for headings, labels, and descriptions; title case for proper nouns (`VOXORA`, `Voxora AI`, `Ultra-Low Data Mode`).
- **Button and action labels:** Action-oriented verb phrases (`Start Calling`, `Explore Technology`, `Switch to Ultra-Low Data`, `Test Microphone`).
- **Numbers, dates, and units:** Always use `tabular-nums` with explicit units (`kbps`, `ms`, `%`, `MB`, `min`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Toggle** → `@components/toggle.html` — `toggle-standard`, `toggle-label`, `toggle-description`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
