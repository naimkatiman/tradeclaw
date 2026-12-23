# Design

Visual system for TradeClaw. The token source of truth is `apps/web/app/globals.css` (Tailwind v4 `@theme` plus CSS variables). This document defines how those tokens become a precise research laboratory: figures first, method beside them, nothing that only decorates.

## Core principles

1. **Evidence before persuasion.** TradeClaw earns trust by showing the dataset, assumptions, costs, sample size, timestamps, and limitations behind a claim. Marketing may simplify the explanation, but it must not outrun the proof.
2. **Null is a valid result.** No signal, insufficient data, flat performance, and failed validation are first-class outcomes. Never replace a null result with optimistic copy, an invented metric, or a positive-looking placeholder.
3. **Brand authenticity before reference matching.** Premium references may influence hierarchy, density, and motion, but TradeClaw keeps its original emerald identity. Emerald also carries positive/up data and rose carries negative/down data, always reinforced by labels and shape.
4. **Layer complexity deliberately.** Marketing establishes the product and proof; the application exposes the full terminal density one click deeper. Do not force app chrome onto the first marketing screen or dilute product screens into sparse SaaS cards.
5. **Data earns visual weight.** Charts, terminals, and 3D views exist to explain real data. Nothing on a screen is there only to decorate it.

## Theme and canvas

TradeClaw uses a near-black/near-white laboratory canvas with crisp contrast, hairline rules, and small amounts of emerald. Dark mode is the signature presentation; light mode is fully supported and must preserve the same hierarchy.

- Dark canvas: `--background: #030506`; cards `#151c1f`; raised surface `#1d2529`; inset surface `#0b1013`; borders `#333e42` to `#556165`.
- Light canvas: `--background: #f4f7f8`; cards `#fdfefe`; raised surface `#edf2f4`; inset surface `#e6ecef`; borders `#b9c4c8` to `#8d9a9e`.

The two themes earn their definition differently, and this asymmetry is deliberate:

- **Light is ink on paper.** Two near-whites can differ by at most ~1.1:1, so surfaces
  stay close to the canvas and the border tiers carry the structure. `--border` is the
  internal divider (~1.8:1 on a card) and `--border-strong` is the component frame
  (~2.9:1, the WCAG 1.4.11 bar for boundaries that identify a component).
- **Dark is emission.** Definition comes from lifting the surface off the canvas
  (`--bg-card` sits ~1.18:1 above `--background`), so panels read without a bright
  wireframe edge; borders stay quieter (~1.6:1 divider, ~2.7:1 frame).

Never carry a dark-tuned effect onto the light canvas unchanged. Elevation is
tokenised per theme — `--shadow-panel`, `--shadow-raised`, `--shadow-pop`,
`--surface-highlight` — and primitives must consume those tokens rather than
hardcoding a shadow. Light uses tight, low-alpha, hue-tinted shadows and sets
`--surface-highlight: transparent`, because a white inset highlight only washes the
top edge of a light surface. Dark keeps the deep diffuse shadow plus the lit top edge.

`.premium-dark-chrome` marks regions that stay dark on a light page (nav, footer,
mobile nav). It carries the whole dark palette, not just the brand tokens: a
descendant reading `var(--text-secondary)` would otherwise get the light value and
render near-invisible on the dark bar.
- Use solid semantic surfaces and one-pixel rules. No glass, blur, glow, dot fields, background grids, or tinted gradients.
- The legacy light-mode utility remapping in `globals.css` exists for compatibility. New components must use semantic variables rather than depending on that layer.

## Color semantics

### Brand and interaction

Original TradeClaw emerald is the brand color: `--brand`, `--brand-bright`, `--brand-soft`, and `--brand-glow`. The light theme uses accessible `#047857` for text and controls; the dark theme uses `#34d399`. Tints and opacity are variants of the same family, not additional accent colors.

Use emerald for:

- the logo and brand wordmark accent;
- active navigation and selected states;
- links, focus rings, interactive borders, chart cursors, and subtle hover fills;
- small live/system indicators when they do not express market direction.

Emerald may identify either the product or a positive/up result, so the surrounding label, sign, icon, and position must make the role explicit. Do not make every surface emerald. A primary CTA is deliberately neutral and high contrast: white with near-black text in dark mode, near-black with white text in light mode. Emerald belongs in focus, hover, selected, and supporting cues rather than becoming the default fill for every control.

### Series that are not gain or loss

Lines that name a strategy or a source use `--series-1` to `--series-5`, in that fixed order and never repeated. They keep clear of emerald and rose, and each line carries its name at its end or in a legend.

### Directional data

Directional data uses the same restrained families:

- Up/positive: accessible text `#047857` in light mode and `#34d399` in dark mode; canvas/WebGL mark `#10b981`.
- Down/negative: accessible text `#be123c` in light mode and `#fb7185` in dark mode; canvas/WebGL mark `#f43f5e`.

Rose is never decorative, branded, selected, or merely "important." Always pair directional color with a sign, label, shape, or position so meaning does not depend on color alone. Supporting colors may remain when they communicate a distinct warning, integration, or feature category; they must not replace emerald in TradeClaw-owned assets, SVGs, or icons. Emerald and rose alone are not separable for every kind of colour vision, which is why the sign, label, or position is mandatory. Amber is reserved for disclosure, warning, and disclaimer callouts.

## Typography

- **Display and UI:** Geist Sans (`--font-geist-sans`). Hero headlines, section openers, navigation, controls, and body copy all use the same family. Hierarchy comes from scale, weight, spacing, and contrast, not a decorative display font.
- **Data:** Geist Sans with tabular numerals for prices, percentages, R multiples, and table values, so a figure can lead a screen at display size in the same voice as the text around it.
- **Identifiers and code:** Geist Mono (`--font-geist-mono`) for code, endpoint paths, hashes, and raw identifiers only.
- **Case and size:** sentence case, no letter-spaced capitals and no small label above a heading. Body text is 15 to 17px, secondary text no smaller than 12.5px. Figures compared in one row share one size.
- Marketing display type may be fluid with `clamp()` and tight leading. Product type uses a compact fixed scale that remains legible at terminal density.
- Keep body copy at or below `72ch`; use short proof-led paragraphs and direct labels. Avoid oversized type that pushes the evidence below the first fold.

## Product layering

### Layer 1: marketing

The homepage and localized marketing pages use a centered **1280px maximum shell** with responsive gutters. Compositions are left-anchored and controlled: clear claim, primary action, visible product proof, then deeper evidence. The home page leads with the finding, its equation, and the evidence plate. On narrow screens its header keeps one evidence action and a menu that reaches Evidence, Lab, and Build. A product preview must not inherit the full dashboard navigation or floating product widgets.

The first screen must name TradeClaw and its finding in plain language before introducing research terminology. On mobile, place the primary action before detailed proof. When performance is discussed, show the causal equation `gross result - modeled cost = net result` and define `R` inline.

### Layer 2: product

Dashboard, screener, strategy, trade, and analytics views are dense working screens. The result comes first, then its evidence, then the controls. Use compact toolbars, ruled data tables, aligned tabular numerals, clear row states, and persistent context. Density is welcome when grouping and hierarchy remain obvious; avoid turning product views into oversized marketing tiles.

Desktop product navigation lives at the top. Mobile product navigation is a fixed **five-item bottom bar** with an icon and a visible text label for every destination, a clearly marked active item, `56px` minimum bar height, and safe-area padding. Keep the five destinations stable; move secondary actions into the appropriate destination instead of adding a sixth item. Marketing pages stay free of the product bottom bar.

## Layout, shape, and depth

- Marketing sections align to the 1280px shell. Copy, controls, and proof align to the shell grid.
- Product shells may use the viewport more aggressively. Prioritize table width, comparison, and scanning over decorative whitespace.
- Use radii from **0 to 6px**. Full pills are for toggles and compact status only.
- Group with space and hairlines first. A frame marks one thing: the evidence plate, a dialog, or a menu. Never place a card inside a card.
- Shadows only lift menus, dialogs, and tooltips from the canvas.
- **Evidence plate** (`.lab-plate`): the one framed surface for a chart or code sample, with its own line and grid tokens (`--lab-plate`, `--lab-line`, `--lab-grid`).
- The claw is a small logo. It is not a background, a sculpture, or an illustration.

## Components and content

- **Primary CTA:** high-contrast white/black polarity via foreground and background tokens. It is singular within a visual region and uses a direct verb.
- **Secondary actions:** bordered neutral surfaces; emerald may appear on hover, focus, or selection.
- **Tables:** `.data-table`, ruled by hairlines, figures aligned to the end; `.data-table-tight` on phones.
- **Stat display:** value, sign, unit, and cost basis stay together, for example `-0.43R / trade, after modeled cost`. A bare large number with a tiny qualifier is not acceptable.
- **Proof block:** cite source or endpoint, time range, sample size, modeled assumptions, last-updated time, and relevant limitation close to the claim. Do not use fabricated logos, testimonials, activity, or "live" labels.
- **Null/empty result:** distinguish "no result" from loading and error. Name why the result is empty or inconclusive, preserve the user's inputs, and offer a relevant next action without implying success.
- **Disclosure:** `.note`, a ruled amber block at body size, for risk, methodology, and "not advice / not a profit claim" framing.
- **Charts:** draw the axis, its unit, and the zero line; label lines directly; show modeled cost, drawdown, and missing data instead of leaving them out. Give keyboard users the same readout as the pointer. Expose a raw JSON link to the endpoint feeding the visual. Tooltips and legends must show units and model status.
- **System states:** every interactive element needs default, hover, focus-visible, active/selected, disabled, and loading behavior. Data regions additionally need honest error, stale, permission, empty, and null-result states. While loading, say in words what is being loaded and keep the page title in place. No shimmer, no invented numbers.

## Trust and proof

Premium means precise, calm, and verifiable, not glossy. Trust is built through evidence visible at the decision point:

- Separate observed data, modeled values, and projections in labels and legends.
- Show data freshness and source provenance wherever recency changes interpretation.
- Keep costs and drawdowns at the same visual hierarchy as returns.
- Never cherry-pick a positive interval without making the range and comparison clear.
- Never render sample/demo values as live account data. Mark demo, delayed, simulated, stale, or unavailable states explicitly.
- Let a negative or null finding remain visually neutral and complete; epistemic honesty is a product feature.

## Interaction and accessibility

- All links, buttons, inputs, selects, and text areas must retain a visible `:focus-visible` treatment: a 2px emerald semantic `--ring` with a 3px offset. Do not remove it or rely on hover alone.
- Active and selected states require more than color: use a marker, border, weight, icon state, or label in addition to emerald.
- Maintain WCAG text contrast in both themes. Use the darker light-theme brand token for emerald text rather than the bright decorative emerald.
- Touch targets should be at least 44px in either dimension even when the visible control is compact. Bottom-nav labels must not disappear on small screens.
- Keyboard order follows visual order. Dialogs, menus, filters, tables, and chart controls must remain usable without a pointer.

## Motion

- Use `cubic-bezier(0.32, 0.72, 0, 1)` or a simple ease-out. No bounce.
- State transitions last `120-200ms`. There is no ambient movement.
- Scroll reveals are progressive enhancement. Content must be fully visible when scroll timelines are unsupported.
- No parallax. Count-up animation may animate only real values that are already server-rendered as text.
- Every ambient, scroll, count-up, ticker, and WebGL animation must honor `prefers-reduced-motion: reduce`. The reduced-motion version shows the complete static content, removes smooth scrolling, and never leaves an element transparent or transformed offscreen.

## 3D / WebGL language

WebGL is **data-only** and always the reader's choice. The default view of any dataset is a flat, exact chart, on desktop and on phones. A 3D view may sit one clear step away when depth carries a real variable, and it then has labelled axes with units. It is never a background, and no generated picture stands in for evidence. Use one scene per page at most, lazy-loaded client-side with `next/dynamic`, no SSR, and `three` without react-three-fiber.

For the Cost Field, the default is the flat evidence chart: the running total of R before and after modeled cost, with the gap between the lines drawn as the cost. "Per trade" counts the same trades by result, also flat. "3D view" is the third choice: each resolved sized trade is an instanced point, left to right is trade order, height is the R multiple, depth is the asset class, and a zero plane separates positive from negative. The zero-plane grid reads from `--costfield-grid` / `--costfield-grid-opacity` and rebuilds on theme change. The gross-to-net step applies modeled cost, so the points visibly shift. Emerald and rose keep their directional meaning; a neutral cursor identifies selection.

Cap DPR at 2, instance points, pause offscreen and on hidden tabs, and fully dispose on unmount. Target less than 200KB gzipped for the Three.js chunk and less than 100KB for the data payload. If WebGL is missing, the flat chart stays; if the data is missing, a text summary of the same numbers stays. Reduced motion may skip interpolation, but it must not omit the evidence.
