---
name: Neo-Luminous Social Grid
colors:
  surface: "#faf8ff"
  surface-dim: "#d2d9f4"
  surface-bright: "#faf8ff"
  surface-container-lowest: "#ffffff"
  surface-container-low: "#f2f3ff"
  surface-container: "#eaedff"
  surface-container-high: "#e2e7ff"
  surface-container-highest: "#dae2fd"
  on-surface: "#131b2e"
  on-surface-variant: "#464555"
  inverse-surface: "#283044"
  inverse-on-surface: "#eef0ff"
  outline: "#777587"
  outline-variant: "#c7c4d8"
  surface-tint: "#4d44e3"
  primary: "#3525cd"
  on-primary: "#ffffff"
  primary-container: "#4f46e5"
  on-primary-container: "#dad7ff"
  inverse-primary: "#c3c0ff"
  secondary: "#712ae2"
  on-secondary: "#ffffff"
  secondary-container: "#8a4cfc"
  on-secondary-container: "#fffbff"
  tertiary: "#005338"
  on-tertiary: "#ffffff"
  tertiary-container: "#006e4b"
  on-tertiary-container: "#67f4b7"
  error: "#ba1a1a"
  on-error: "#ffffff"
  error-container: "#ffdad6"
  on-error-container: "#93000a"
  primary-fixed: "#e2dfff"
  primary-fixed-dim: "#c3c0ff"
  on-primary-fixed: "#0f0069"
  on-primary-fixed-variant: "#3323cc"
  secondary-fixed: "#eaddff"
  secondary-fixed-dim: "#d2bbff"
  on-secondary-fixed: "#25005a"
  on-secondary-fixed-variant: "#5a00c6"
  tertiary-fixed: "#6ffbbe"
  tertiary-fixed-dim: "#4edea3"
  on-tertiary-fixed: "#002113"
  on-tertiary-fixed-variant: "#005236"
  background: "#faf8ff"
  on-background: "#131b2e"
  surface-variant: "#dae2fd"
typography:
  headline-xl:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: "700"
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: "700"
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: "600"
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: "600"
    lineHeight: 24px
    letterSpacing: -0.005em
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: "400"
    lineHeight: 24px
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: "400"
    lineHeight: 20px
  body-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: "400"
    lineHeight: 16px
  label-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: "600"
    lineHeight: 20px
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: "600"
    lineHeight: 16px
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 10px
    fontWeight: "600"
    lineHeight: 14px
    letterSpacing: 0.02em
  display-stat:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: "800"
    lineHeight: 32px
    letterSpacing: -0.03em
rounded:
  sm: 0.5rem
  DEFAULT: 1rem
  md: 1.5rem
  lg: 2rem
  xl: 3rem
  full: 9999px
spacing:
  gutter: 0.75rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.5rem
---

## Brand & Style

This design system targets urban Gen Z and young millennials (ages 18–28) seeking spontaneous, activity-based companionship. The aesthetic combines hyper-clean utility with modern youth culture: tactile micro-glassmorphism, subtle chromatic light leak gradients, and ultra-smooth curved surfaces that feel polished, energetic, and safe.

### Creative Philosophy & Aesthetic Tenets

- **Luminous Transparency:** Key actionable layers float on frosted backdrops (`backdrop-blur-md` to `backdrop-blur-xl`) with ultra-fine inner glow strokes (`rgba(255, 255, 255, 0.6)`), avoiding muddy or flat gray surfaces.
- **Activity & Purpose-First:** The emotional core is shared action, zero pressure, and mutual interests. Avoid high-stakes dating paradigms; design elements must project utility, clarity, and excitement around shared offline adventures.
- **Micro-Sensory Touch:** Touchpoints feature fluid scale micro-interactions (`active:scale-98`), soft ambient gradients, and crisp high-contrast content anchors.

### Compliance & Category Guardrails

- **Regulatory Framework:** Strictly aligned with WeChat Mini Program category standards for **"Utility - Booking & Event Registration" (工具 - 预约/报名)**.
- **Forbidden Lexicon:** Barred terminology includes "相亲", "交友", "恋爱", "速配", "红娘", "私聊约会", or any direct marital/romantic references.
- **Mandatory Lexicon:** Strictly utilize collaborative, event-based terms: "发起活动", "组队", "活动报名", "搭子", "组局", "履约信用", "同行伙伴".

## Colors

The palette establishes high visual energy through rich blue-violet spectra, balanced by crisp slate neutrals and an electric emerald accent for trust and high affinity signals.

### Color Tokens & System Roles

- **Primary Accent (`#4F46E5` - Indigo):** Drives primary buttons, brand icons, and interactive focus rings.
- **Secondary Accent (`#7C3AED` - Violet):** Combined with Indigo in linear gradients (`linear-gradient(135deg, #4F46E5 0%, #7C3AED 100%)`) for hero badges, call-to-action fills, and celebratory states.
- **Tertiary Accent (`#10B981` - Emerald):** Reserved exclusively for "AI Match Rating" pills, high-compatibility highlights, verified identity checks, and confirmed booking tags.
- **Neutral Primary (`#0F172A` - Deep Slate):** Headlines, hero titles, primary text glyphs; ensures WCAG AAA readability.
- **Neutral Muted (`#64748B` - Slate Muted):** Subtitles, meta-tags, auxiliary counts, timestamp text.
- **Canvas Base Layer (`#F8FAFC`):** The primary view surface across all screen scaffolds.
- **Surface Elevation Layer (`#FFFFFF` with `#F1F5F9` structural fills):** Used for elevated activity cards, bottom sheets, and segmented controls.

## Typography

The type system prioritizes modern legibility, youthful structural geometry, and balanced density suited for high-information Chinese and Latin mixed layouts.

### Structural Scale & Hierarchy

- **Primary Font:** `Plus Jakarta Sans` as the primary Latin font, paired with standard system CJK fallbacks (`PingFang SC`, `Hiragino Sans GB`, `Microsoft YaHei`).
- **Hierarchy Mapping:**
  - `headline-xl` (32px): Activity detail headers and modal greetings.
  - `headline-lg` (24px): Page titles and primary screen headers.
  - `headline-md` (20px): Activity card titles.
  - `body-md` (14px): Standard copy, rules description, host introductions.
  - `label-md` (12px): Tags, category pills, distance badges, status indicators.
  - `display-stat` (28px): Used strictly for AI match metrics (e.g., "98%") and user trust scores.

## Layout & Spacing

Designed around the standardized 390px mobile viewport (iPhone standard reference for WeChat Mini Programs), the layout maintains tight compact efficiency paired with expansive breathing room inside elevated surfaces.

### Viewport & Boundaries

- **Base Canvas:** 390px mobile fluid layout with a maximum constrained web view width of 480px.
- **Outer Canvas Margins:** Strict `16px` (`margin: 1rem`) screen-edge gutter to preserve edge balance without crowding thumb arcs.
- **Grid Structure:** Single-column content stream for the primary feed; dynamic 2-column masonry grid for thumbnail-based event exploration cards with `12px` (`gutter: 0.75rem`) horizontal and vertical separation.

### Safe Areas & Mini Program Offsets

- **Top Offset:** Reserve dynamic padding for the WeChat Top Capsule (`wx.getMenuButtonBoundingClientRect()`), rendering a top header area between `44px` and `52px` plus device status bar height.
- **Bottom Clearance:** Ensure `padding-bottom: calc(env(safe-area-inset-bottom) + 72px)` on all scroll containers to prevent card clipping beneath the sticky bottom booking bar.

## Elevation & Depth

Depth is articulated through translucency, layered optical blurs, and luminous rim-lighting rather than heavy dirty drop shadows.

### Elevation Hierarchy

- **Level 0 (Canvas Base):** Solid `#F8FAFC`, background ambient glow spots (subtle, large-radius radial gradients: Indigo `rgba(79, 70, 229, 0.06)` and Violet `rgba(124, 58, 237, 0.05)`).
- **Level 1 (Card & Feed Surfaces):** Solid `#FFFFFF` or translucent `rgba(255, 255, 255, 0.85)` with `backdrop-blur-md`, framed by a micro-border `1px solid rgba(226, 232, 240, 0.8)`, cast with shadow: `0 4px 20px -2px rgba(15, 23, 42, 0.04)`.
- **Level 2 (Floating Action Capsule & Interactive Cards):** `rgba(255, 255, 255, 0.94)`, `backdrop-blur-lg`, outer border `1px solid rgba(255, 255, 255, 0.9)`, inner rim highlight `inset 0 1px 0 rgba(255, 255, 255, 1)`, shadow: `0 12px 32px -4px rgba(79, 70, 229, 0.12)`.
- **Level 3 (Sticky Bottom Bar & Modal Sheets):** `rgba(255, 255, 255, 0.92)`, `backdrop-blur-xl`, top border `1px solid rgba(241, 245, 249, 0.8)`, shadow: `0 -10px 30px rgba(15, 23, 42, 0.06)`.

## Shapes

The design system embraces deep, comfortable curvatures that eliminate clinical rigidity and evoke youth-oriented hardware and app standards.

### Geometric Rules

- **Full Pill (`9999px`):** Reserved for primary CTA buttons, filter chips, search bars, AI match reason badges, and avatar frames.
- **Card Tier 1 (`24px` / `rounded-2xl`):** Standard activity cards, user profile panels, and sheet popups.
- **Card Tier 2 (`28px` to `32px` / `rounded-3xl`):** Featured hero event showcase cards and full-bleed media banners.
- **Internal Elements (`12px` to `16px`):** Image thumbnails nested inside cards, radar charts, and form sub-containers.

## Components

### 1. AI Intelligent Search Capsule

- **Structure:** Pill shape (`h-12`, `rounded-full`), background `rgba(255, 255, 255, 0.8)` with `backdrop-blur-md` and a subtle shifting gradient border (`border border-indigo-200/50`).
- **Features:** Left icon sparkles with an Indigo-to-Violet gradient; placeholder text set to `body-md` in `#64748B` reading _"输入偏好，AI 帮你找今晚的局..."_; trailing voice/filter icon button with soft haptic tap response.

### 2. AI Match Badge & Context Pill

- **Structure:** Compact capsule (`px-3 py-1`, `rounded-full`).
- **Style:** Background tinted with Emerald surface (`rgba(16, 185, 129, 0.1)`), border `1px solid rgba(16, 185, 129, 0.25)`.
- **Content:** Left icon `✨`, typography `label-sm` in bold `#10B981`. Displays match index and dynamic reason (e.g., _"✨ AI 匹配度 96% · 共同喜爱羽毛球与精酿"_).

### 3. Trust Score Radar & Mini Ring

- **Structure:** Compact circular progress ring or 5-axis mini radar chart.
- **Visuals:** Base track `#F1F5F9`, active arc rendered in Indigo-Violet gradient (`#4F46E5` -> `#7C3AED`).
- **Metric Anchor:** Centered numeral in `label-lg` with a micro sub-label: _"履约极佳 780"_, anchoring credibility without financial credit implications.

### 4. Activity Big-Picture Stream Card

- **Structure:** Border-radius `24px`, background `#FFFFFF`, shadow Level 1.
- **Layout:**
  - Hero image: 16:9 or 4:3 high-quality activity visual with rounded top (`20px`).
  - Overlay floating tags: Top-left Category Pill (e.g., _"户外徒步"_), Top-right Cost Pill (_"AA制 约 ¥45"_).
  - Body section: Title (`headline-sm`, 1-line truncation), date & district badges (`body-sm`), member avatar stack (showing joined companions with `+3` counter).
  - Bottom row: AI Match Badge paired with instantaneous status tag (_"组队中 3/6人"_).

### 5. Sticky Bottom Booking & Safe Action Bar

- **Structure:** Fixed at bottom screen edge, background `rgba(255, 255, 255, 0.95)`, `backdrop-blur-xl`, with safe-area padding at bottom.
- **Layout:**
  - Left zone: Dual secondary actions (Bookmark / Share event) in vertical icon-plus-label format (`10px` muted text).
  - Right zone: Master Call to Action button. Full pill height `48px`, vibrant gradient (`linear-gradient(135deg, #4F46E5, #7C3AED)`), bold white text (`label-lg`), with guaranteed anti-miss touch tap sizing. Text strictly adheres to utility compliance: _"立即报名组队"_ or _"申请加入该局"_.
