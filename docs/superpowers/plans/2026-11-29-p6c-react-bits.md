# P6c React Bits Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Integrate the eight React Bits components the user picked, tailored to the Provenance design system so they read as one product.

**Architecture:**
- **Source:** each component is pulled from the configured `@react-bits` registry (TS + Tailwind variant) into `src/components/bits/`. Each then gets a thin wrapper in `src/components/motion/` that fixes the props to the design tokens, handles `prefers-reduced-motion`, and keeps all motion code out of feature components.
- **Bundle:** the landing-only pieces (Particles, CardNav, ScrollReveal, AnimatedContent) load with `next/dynamic` only on `/`, so the app screens don't carry them.
- **Icons:** Hugeicons is swapped for lucide, the app's existing icon set, so there is one icon library.

**Tech Stack:** Next.js 16.4, React 19.3, Tailwind v4, the shadcn CLI with the `@react-bits` registry, `gsap` 3.13, `motion` 12. The other picks ship without dependencies.

**Spec:**
- The user's picks, verbatim: Particles for the landing background; ScrollReveal while scrolling down; AnimatedContent for the landing page; ClickSpark on all buttons; StarBorder on important buttons such as Send, not all; MagicBento for the operator and analytics views; CardNav; ThoughtLine for the chat (micro).
- The user's instruction: "tweak them accordingly to fit into the overall theme for cohesion".
- `docs/requirements/DESIGN_BRIEF.md` §2 (one orange stamp per viewport, no glowing AI motifs, gradient only on the landing hero), §3 motion ("150–200 ms ease-out for drawer and disclosure transitions; zero ambient animations. Honor `prefers-reduced-motion`"), §10 accessibility.
- **Precedence:** where a pick conflicts with the brief, the user's explicit pick wins on *whether* the component is used. The brief wins on *how*: colours, glow, intensity, idle motion and reduced motion. Each tailoring below states the conflict it resolves.

## Global Constraints

- **Install:** `npx shadcn add @react-bits/<Name>-TS-TW` from `apps/web`, then check `package.json` and the imports. P6a's add resolved an alias to a stray npm package, so verify every time.
- **Colour:** tokens only. Sparks, stars, particles and edge light use `ink`, `charcoal`, `on-dark` or `brand` at most. At most one orange element per viewport, counting the effects.
- **Glow:** none. Bloom, glow, constellation lines and "live artwork" are turned off.
- **Reduced motion:** the reduced-motion path for each component is a static render (Particles draws one still frame; reveals show the content in place; sparks and stars are off).
- **Dark theme:** every component reads token CSS variables, so it follows the theme without code changes.
- **Performance:** Particles pauses when off-screen or when the tab is hidden, and its device-pixel ratio is capped at 1.5. Landing pieces are dynamically imported; app routes must not grow by more than 40 kB gzip (measured from the `next build` output).
- **Keyboard:** CardNav and MagicBento stay fully keyboard-usable, with visible focus.
- **Unchanged gates:** web test, lint, typecheck, knip and build all pass; one orange per viewport; no horizontal scroll at 320, 768 and 1280.
- **Commits:** every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Tailoring decisions (by component)

| Pick | Where | Tailoring (brief rule it satisfies) |
|---|---|---|
| Particles | `/` hero band, behind the text | Sparse field (about 60 points), slow drift, `on-primary` dots at 25% opacity, glow and constellation lines off, no cursor attraction. A still frame under reduced motion. (No glowing motifs; motion limited to the public landing page.) |
| ScrollReveal | `/` section headings (h2) | Unblur and rise once, about 500 ms, then done; not on body text. Reduced motion shows the text immediately. |
| AnimatedContent | `/` section bodies (product frame, step cards, results table, close) | A 24 px rise and fade, once per element, no 3D tilt or blur. Reduced motion shows the content immediately. |
| ClickSpark | Every `<Button>` in the app and on the landing page | 6 short dashes in `currentColor` (so ink, on-dark or on-primary by context), 300 ms. Never orange on cream. Off under reduced motion. |
| StarBorder | Primary actions only: chat **Ask**, **Upload files**, **Create workspace**, landing **Try the demo** | A subtle single star in `on-primary` on the orange fill (or `on-action` on dark). It travels only while the button is hovered or focused, never idle, so there is no ambient motion. Off under reduced motion. |
| MagicBento | Analytics summary tiles and Operator service cards | Uses the grid layout and the cursor-following edge light (`hairline-strong`, no glow). Particles, tilt and "live artwork" off. The existing tile content and semantics stay (`dl`/`li`, labels). |
| CardNav | `/` header only (the app shell keeps the brief's sidebar) | Opens to three cards: Product (Try the demo, Sign in), Evaluation (report, metrics), Source (GitHub, docs). Cards are `surface-card` with hairline borders, the 200 ms ease-out the brief allows for disclosures, Escape closes it, and focus returns to the toggle. |
| ThoughtLine | Chat, replacing the stage line while an answer streams | Steps in order: Checking the question, Searching documents, Querying tables, Writing the answer, Checking citations. A live elapsed clock in mono, folding to one line ("Answered in 3.4 s · 5 steps") when done. The existing polite live region still announces stages; ThoughtLine is `aria-hidden` so nothing is announced twice. |

---

### Task 1: Import and adapt the kit

**Files:**
- Create: `src/components/bits/*.tsx` (the 8 registry files, edited in place: Hugeicons swapped for lucide, colours swapped for token CSS variables, glow/tilt/artwork props removed or defaulted off)
- Create: `src/components/motion/reduced-motion.ts` (`useReducedMotion(): boolean` via `matchMedia`)
- Create the wrappers: `src/components/motion/{particles-field,reveal,spark,star-button}.tsx`
- Test: `src/components/motion/motion.test.tsx`

**Interfaces:**
- Produces:
  - `useReducedMotion(): boolean`
  - `<ParticlesField />`: fills its parent, `aria-hidden`
  - `<RevealHeading as="h2" id>{text}</RevealHeading>`
  - `<Reveal>{children}</Reveal>`, the AnimatedContent wrapper
  - `<SparkLayer>{children}</SparkLayer>`, applied once in `providers.tsx` and listening to clicks on `button`, `[role=button]` and `a[data-spark]`
  - `<StarButton>`, the StarBorder wrapper around `Button` (`variant="primary"` or `"dark"`)

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - Under a mocked `prefers-reduced-motion: reduce`, `Reveal` renders its children visible with no transform, and `SparkLayer` draws no canvas.
  - `ParticlesField` is `aria-hidden` and draws no glow or lines; assert the component's glow and lines props are off.
  - `StarButton` keeps the button's accessible name and `aria-busy`/disabled behaviour, and its star element is `aria-hidden` and present only while hovered or focused.
  - No file in `src/components/bits` contains a hex colour or imports `@hugeicons/*`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Run `npx shadcn add` for the 8 items; if dependencies come in, keep only `gsap` and `motion`.
  - Adapt the files and write the wrappers.
  - Read the component source before changing props; record any prop the plan assumed but the component lacks as a ruling.
- [ ] **Step 4: Run the gates.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): React Bits components adapted to the design tokens`.

### Task 2: App screens

**Files:**
- Modify: `src/app/providers.tsx` (SparkLayer)
- Modify, for StarButton on the four primary actions: `chat/composer.tsx`, `documents/upload-dialog.tsx`, `workspaces/workspace-grid.tsx`
- Modify: `chat/chat-view.tsx` (ThoughtLine)
- Modify, for MagicBento: `analytics/analytics-view.tsx`, `operator/operator-view.tsx`
- Test: the existing tests plus new ones in `chat.test.tsx`, `analytics.test.tsx` and `operator.test.tsx`

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - While streaming, the chat shows a ThoughtLine listing the stages reached so far, and it folds to "Answered in … · N steps" when done; the live region is unchanged.
  - The analytics summary still exposes the same `dl` values inside the bento grid.
  - Operator services stay as named list items inside the bento grid.
  - The four primary actions carry the star wrapper; no other button does (assert it is absent on Search and Save changes).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the gates.** Then live: ask a question and watch the ThoughtLine; hover Ask; click buttons; check Analytics and Operator in light and dark.
- [ ] **Step 5: Commit** `feat(web): thought line in chat, bento insight grids, sparks and star actions`.

### Task 3: Landing page

**Files:**
- Modify: `src/app/page.tsx`, `src/app/page.test.tsx`
- Create: `src/app/landing/landing-nav.tsx` (CardNav) and `src/app/landing/hero-background.tsx` (dynamic Particles)

**Steps:**
- [ ] **Step 1: Write failing tests.**
  - The header nav opens with its toggle button, shows the three card groups with real links, closes on Escape and returns focus.
  - Each h2 is wrapped by the heading reveal; each section body by `Reveal`.
  - The hero contains the `aria-hidden` particles layer.
  - The existing landing tests still pass: the h1, one action wording, honest numbers, no hex.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Dynamically import the Particles, CardNav and reveal wrappers on `/` only.
- [ ] **Step 4: Run the gates** and the design-taste copy-lint (still 0 FAIL). Then live at 1440, 768 and 390, normal and reduced motion: the particles stay calm and pause off-screen, reveals run once, the nav is usable with the keyboard, and the one-orange rule holds.
- [ ] **Step 5: Commit** `feat(web): landing particles, card nav and scroll reveals`.

### Task 4: Verification, docs, PR

**Steps:**
- [ ] **Step 1: Budget.** Compare the `next build` route sizes against main: app routes grow by no more than 40 kB gzip, and the landing route's growth is recorded.
- [ ] **Step 2: Browser sweep.** All screens at 1280, 768 and 320 in light and dark; one orange per viewport; no horizontal scroll; reduced motion produces no motion (emulate it and check that no running animations remain, using `document.getAnimations()` plus each canvas's frame counter).
- [ ] **Step 3: Docs.** Add a P6c section to `docs/progress.md` covering the tailoring table, the brief conflicts and how each was resolved, and bundle numbers. Add a short "Motion" note to `DESIGN.md`'s prose recording the user-approved exceptions (landing particles, reveals, sparks, star borders).
- [ ] **Step 4: Commit, push and open the PR** "P6c: React Bits integration", then run the final whole-branch review.
