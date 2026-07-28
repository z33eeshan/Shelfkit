# ShelfKit

**One brief in. A complete, coherent, spec-valid, testable Play Store kit out.**

This is the first build increment against the ShelfKit PRD: the **composition and
preflight engine**. The PRD's own next step was *"prototype the preflight engine
first, not the UI — it is the hardest part and the entire promise rests on it"*,
so that is what exists here, end to end and under test.

```
packages/engine/
```

---

## What runs today

```bash
cd packages/engine
npm install
npm run demo            # full pipeline, writes a store kit + experiment pack to out/
npm run demo:icons      # Icon Studio: 8 designs, preflight, search-row preview, icon kit
npm run demo:feature    # Feature graphic: three layouts, preflight, recommendation
npm test                # 101 tests
npx tsc --noEmit        # typecheck
npx tsx src/cli/contact-sheet.ts   # renders frame 1 of all five directions side by side
```

`npm run demo` walks the whole flow with generated fixtures — no assets or API
keys needed:

1. **Screens ingested** — palette extracted, screen types classified, status
   bars detected, low-resolution uploads flagged before any effort is invested.
2. **Category Map built** — five competitor listings analysed into palettes,
   layout archetypes, device treatments and text density, then scored for
   saturation and turned into a **Differentiation Axis** recommendation.
3. **Five creative directions generated** — never more, each with its own
   rationale, each a distinct layout and ground.
4. **A set composed** — frames ordered by narrative role, captions written to
   character budgets the layout derived.
5. **Preflight run** — 14 checks, failures auto-resolved and reported.
6. **Exported** — phone, 7" and 10" tablet PNGs, the feature graphic in three
   layouts, plus manifest and preflight report.
7. **Experiment pack** — single-axis variants, descriptively named, with a
   hypothesis sheet and a run order that respects Play's one-default-graphics-
   experiment-at-a-time limit.

---

## The three pillars, as built

### 1. Render Guarantee — `src/preflight/`

Fourteen checks across layout, typography, color and store spec. Failures are
**auto-resolved and reported** (`"Frame 4 caption reduced from 3 lines to 2 to
protect legibility"`), not just flagged. Only unresolvable failures block
export, and those carry a specific instruction.

Three implementation choices make the guarantee real rather than aspirational:

- **Text is measured against real font tables** (`opentype.js`), never
  estimated. The solver knows exactly how wide a line is.
- **Text is rendered as outlined paths.** The rasterizer never resolves a font,
  never substitutes one, never re-wraps. A test asserts the SVG contains no
  `<text>` element and no `font-family`, and that two renders of the same scene
  produce byte-identical output.
- **Glyph coverage is proven, not assumed.** Check 6 catches the missing-CJK-
  glyph failure that silently ruins a localised set.

### 2. Contrast Engine — `src/category/`

Competitor frames are classified into the same eight-archetype vocabulary the
composition layer builds in — which is what makes *"100% of your category uses
Centered Device"* actionable rather than trivia. Saturation scoring across five
dimensions produces the Differentiation Axis, and confidence scales with how
much evidence there actually is.

**Guardrail, enforced in code:** only abstract signals are derived — palettes,
layout skeletons, text statistics. No competitor pixel is ever composited into
a user's output.

### 3. Experiment Pack — `src/variants/`, `src/export/`

Every variant moves **exactly one axis** from the control, so a win is
attributable. Names are descriptive (`v03_dark_benefit-led_framed`), never
`variant_3`. Past the single-axis budget, combined-axis cells are generated but
explicitly labelled as exploratory. The hypothesis sheet carries the platform
constraints that decide what you can actually learn this month.

---

## Icon Studio — `src/icon/`

`npm run demo:icons` analyses competitor icons, generates eight designs,
preflights each, and exports a complete icon kit.

Marks are **vector compositions on a 512-unit grid**, not generated imagery,
and the reason is the same one that governs the screenshot engine: because we
know the geometry, we can *compute* whether a mark survives at 48px — the size
Play actually shows it at in a search row — instead of hoping. A raster can
only be inspected after the fact.

Eight icon checks, six computed from the design and two measured from the
rendered bytes so they verify the export rather than our intent:

| # | Check |
|---|---|
| 1 | Mark contrast ≥ 4.5:1 against its own ground |
| 2 | Narrowest feature ≥ 2px at 48px, confirmed against the 48px render |
| 3 | Inside the adaptive-icon 66dp safe circle |
| 4 | Clear of the corners Play rounds away |
| 5–6 | Separates from both the light and dark Play surfaces |
| 7 | 512×512 32-bit PNG, sRGB |
| 8 | Corners not pre-rounded |

**Two spec corrections went in with this.** The icon constants were wrong in
ways that produce bad assets:

- `adaptiveSafeRatio` was `0.66`. The real figure is `66/108` — the safe circle
  is 66dp on a 108dp layer canvas, and the mask is 72dp. Both are now encoded.
- Nothing prevented pre-rounded corners. **Play applies its own rounding**, so
  a pre-rounded 512 shows as dark notches inside Play's mask. The store icon is
  now exported full-bleed square, rounding appears only in previews and the
  legacy density set (which nothing masks), and check 8 samples the exported
  corner against the adjacent edge to prove it.

Three asset families come out, genuinely different shapes rather than one PNG
resized: the 512 store icon, 108dp adaptive foreground/background layers with
`ic_launcher.xml`, and the pre-rounded legacy density set.

**Search-row preview.** Your icon rendered in a Play results row beside the
competitors we analysed — an icon judged alone always looks fine. Competitors
are drawn as **abstract swatches** by default (their measured ground and mark
coverage, never their artwork); real artwork can be rendered for on-screen
comparison, and `exportIconKit` never writes a row containing it.

## Feature graphic — `src/feature/`

`npm run demo:feature` builds all three PRD layouts — logo-led, benefit-led and
screenshot-led — from the **chosen creative direction**, composed into the same
Scene graph as the screenshots. Same text-fit solver, same outlined-path
renderer, same collision resolution. A feature graphic that does not look like
the screenshots it sits above is the coherence problem this product exists to
solve, one asset later, so continuity is structural rather than a matter of
care.

It is also wired into `exportStoreKit`, so one brief really does produce the
whole kit rather than sending the user to a second tool.

Eight checks of its own, because **Play's screenshot rules would reject this
asset for the wrong reason** — 1024×500 is 2.048:1, outside the 1:2–2:1 window
screenshots must sit in. A test asserts exactly that, so nobody later "fixes"
it by reusing the screenshot checks.

Two beyond the obvious dimension and encoding checks:

- **Copy survives side cropping.** Play renders this asset at several aspect
  ratios and trims the sides on some, so copy is held inside a central band
  rather than merely inside the edge inset. This is our conservative standard,
  not a Google rule, and it is labelled as such in the spec.
- **Visual continuity.** The rendered graphic's dominant colours are compared
  against the direction's ground. A screenshot-led layout whose imagery swamps
  the brand colour would break the listing's coherence quietly, so it is
  measured rather than assumed.

Missing assets **downgrade the layout instead of failing** — logo-led without a
generated icon falls back to benefit-led and says so, because a user who needs
an asset today should not be blocked by one they have not made yet. The
manifest records both the layout asked for and the one composed, and recommends
one with a reason.

## Design decisions worth knowing

**The layout engine is deterministic; only the words are generated.** A
generative image model cannot promise "no overlapping text, no missing fonts".
AI writes copy and proposes palettes; a real layout system with real typography
rules draws the pixels.

**The layout decides how long the copy may be.** Boxes are placed first,
character budgets are derived from those boxes, and the caption generator is
constrained to them. Copy cannot break layout by construction, not by retry.

**Copy is never truncated.** `compress()` removes filler and will drop a
trailing clause, but it will not lop words off the end — "Know what you owe
before it is due" must never ship as "Know what you owe before". When copy
cannot be shortened honestly it comes back whole and flagged, and the solver
sets it smaller or across another line.

**The user's value proposition wins frame 1.** Even when it exceeds the target
budget, it is kept and set smaller rather than swapped for a shorter generic
line — with a note saying so.

**We will not invent social proof.** The social-proof variant needs a real
rating line in the brief; without one it falls back and says why.

**No entitlement logic exists in the export path.** The download is not the
paywall, so there is nothing there to gate.

---

## Bugs the tests caught

Worth recording, because each was a silent failure:

| Bug | Consequence |
|---|---|
| Safe-area insets were not grid-aligned | The safe-area fixer and the grid fixer each undid the other; preflight never converged and reported the same "fix" every pass |
| `ensureContrast` walked lightness one way only | Could not reach AA against mid-tone brand grounds — it shipped the near-miss |
| Differentiation confidence scaled by dimension count, not evidence | A 100% share across a single frame reported as 100% confidence |
| Every DejaVu face throws during shaping in this parser | Would have failed mid-render, after the user did all the work. Faces are now probed by measuring and outlining real text, not just parsing |
| Support line reused the caption's source | Frames rendered the same sentence twice |
| `adaptiveSafeRatio` was 0.66 rather than 66/108 | Adaptive marks sized against the wrong safe circle |
| Nothing stopped pre-rounded store icons | Baked corners show as dark notches inside Play's own mask |
| Play's 500px feature-graphic height is not a multiple of the 8px grid | Safe-area height landed off-grid — the same conflict that stalled screenshot preflight. Snapped inward |
| Font paths were hardcoded to Linux | `defaultRegistry()` threw on every Windows and macOS machine, taking 5 of 8 test files with it. Found by running it on Windows |
| Discovered paths kept the candidate list's forward slashes | On Windows `path.join` produced backslashes for the same file, so path comparisons disagreed with themselves. Paths are now normalised on store |

---

## Not built yet

Stated plainly rather than implied:

- **F3 caption pattern analysis** needs OCR. Competitor captions live inside
  screenshots as pixels, so length, tone and case style are not knowable from
  the image alone. Rather than invent numbers, `captionPattern.source` reports
  `'unavailable'` and a `TextRecognizer` interface is left for a real
  implementation. **This is an open product question the PRD assumed away.**
- **Play listing fetch** — `CompetitorInput` takes buffers. Whether we build a
  fetcher or license a store-data API is PRD open question 1 and needs deciding
  before it is written.
- **F11 Editor**, **F13 localisation**, **F14 persistence**, and the web UI.
- The hypothesis sheet is Markdown, not PDF.

**Screen classification is a genuine weak spot.** The heuristic in
`src/ingest.ts` misclassifies the synthetic fixtures often enough to be worth
saying out loud. It only steers frame ordering and fallback copy, so a wrong
guess costs a suggestion rather than a broken frame — but it is not good yet.

## Fonts

`discoverFaces()` resolves each logical family (Grotesk, Editorial, Neutral,
CJK) against a per-platform list of candidate files, taking the first that
**parses, measures and outlines** real text — probing, not existence-checking,
because some fonts parse cleanly and then throw during shaping.

Set `SHELFKIT_FONT_PATHS` to one or more directories if your fonts live
somewhere the built-in list does not know about.

Two consequences worth stating:

- **CJK coverage is optional.** opentype.js cannot read `.ttc` collections,
  which is the format Windows and macOS ship nearly all their CJK faces in. The
  script-coverage test skips rather than fails there — a red test would be
  reporting the platform, not a defect.
- **Output is only byte-identical on machines that resolve the same files.**
  The determinism guarantee holds per-machine. A production deployment ships
  its own licensed faces, which is the only way to make it hold everywhere.
