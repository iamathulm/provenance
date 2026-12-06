# Accessibility report (NFR-06)

Target: no critical WCAG 2.2 AA violations, no horizontal page scroll at 320, 768 and desktop widths, keyboard-complete flows, one orange element per viewport. Checked 2026-12-06 against the Docker stack (`docker compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --wait`), signed in as the demo user.

## Method

- **Layout** (`apps/web/e2e/layout.spec.ts`): every screen at 320, 768 and 1280 px in light and dark. Fails when `scrollWidth` exceeds the window or, at any scroll position, more than one element in view is filled with `--color-primary` or `--color-brand`.
- **axe** (`e2e/a11y.spec.ts`): `@axe-core/playwright` with the `wcag2a`, `wcag2aa`, `wcag21aa` and `wcag22aa` tags, on every screen at 1280 and 320 px in light and dark, with and without reduced motion. Critical findings fail the run. Serious ones do not fail the run; they are written to `test-results/a11y-serious-<project>.json`, and so are the checks axe could not decide.
- **Keyboard** (`e2e/keyboard.spec.ts`): after sign-in, each control is reached with Tab and used with the keyboard: skip link into the main content; upload a file; run a search; ask a question (an answer recorded from Groq, replayed), Tab to the first citation chip, Enter to open the source drawer, axe on the open drawer, Escape, and focus returns to the chip. Not the keyboard: sign-in, one setup search that warms the retrieval models, and choosing the file (`setInputFiles`, because the operating system's file dialog cannot be driven by a script).
- **Contrast review** (manual, below).

Screens: `/`, `/sign-in`, `/workspaces`, and the workspace `chat`, `documents`, `search`, `analytics` and `settings` pages, `/account`, `/operator`.

## Result

| Check | Result |
|---|---|
| Horizontal scroll at 320 / 768 / 1280, light and dark | none on any screen |
| Orange elements in view | at most one at every scroll position on every screen (the primary action, or the hero band on `/`) |
| axe critical | **0** on every screen, both widths, both themes |
| axe serious | **0** after the fixes below |
| axe on the open source drawer | 0 critical, 0 serious |
| Keyboard flows | skip link, upload, search, citation and drawer all pass |

### Found and fixed

| Finding | Where | Fix |
|---|---|---|
| `scrollable-region-focusable` (serious) | the scores table on `/`, the model usage table on `/operator`, at 320 px | the scroll container is a focusable `region` with a label and a focus ring |
| `definition-list`, `dlitem` (serious) | score groups on `/operator`: each term and value sat in a `div` with `role="group"`, which a `dl` does not allow | dropped the role; the term names the pair |
| Wordmark contrast (found by hand, axe could not decide) | the gradient wordmark in the nav, dark theme: its orange stop was `--color-primary`, 2.91:1 on the dark canvas, under the 3:1 that large bold text needs | the stop is now `--color-link`, which is the same orange in light (5.7:1) and a lighter one in dark (8.0:1) |

## Contrast review

Automatic checks (axe `color-contrast`) ran on every screen. The token pairs below were computed from `apps/web/src/styles/tokens.css` (WCAG relative luminance); `tokens.test.ts` holds the dark-theme ones as tests. Text needs 4.5:1, boundaries 3:1.

| Pair | Needs | Light | Dark |
|---|---|---|---|
| ink on canvas | 4.5:1 | 15.2:1 | 17.3:1 |
| body on canvas | 4.5:1 | 10.6:1 | 13.7:1 |
| charcoal on canvas | 4.5:1 | 6.8:1 | 9.3:1 |
| mute on canvas | 4.5:1 | 5.5:1 | 7.4:1 |
| ink on card | 4.5:1 | 16.3:1 | 15.9:1 |
| body on card | 4.5:1 | 11.4:1 | 12.6:1 |
| charcoal on card | 4.5:1 | 7.2:1 | 8.5:1 |
| charcoal on bone | 4.5:1 | 6.3:1 | 8.2:1 |
| charcoal on sand | 4.5:1 | 5.7:1 | 8.0:1 |
| link on canvas | 4.5:1 | 5.7:1 | 8.0:1 |
| on-action on action | 4.5:1 | 15.9:1 | 15.9:1 |
| on-primary on primary | 4.5:1 | 6.1:1 | 6.1:1 |
| ink on citation highlight | 4.5:1 | 14.5:1 | 12.3:1 |
| success text on its surface | 4.5:1 | 5.4:1 | 8.1:1 |
| warning text on its surface | 4.5:1 | 5.6:1 | 8.6:1 |
| error text on its surface | 4.5:1 | 5.6:1 | 7.5:1 |
| charcoal vs canvas (edges) | 3:1 | 6.8:1 | 9.3:1 |
| action vs canvas (button edge) | 3:1 | 15.2:1 | 17.3:1 |

The wordmark mixes ink and the link orange (`--color-link`). Both stops are in the table above (ink on canvas, link on canvas). Before the fix its orange stop was `--color-primary`, which is 2.9:1 on the dark canvas.

## Known issues and limits

- **Three nav controls are left for manual review by axe** (`color-contrast`, reason `bgOverlap`): the gradient wordmark, the sliding-text menu button and the pill on the right, because other elements overlap their boxes. Their pairs are in the table above. They are not violations.
- **Not exercised:** screen readers (VoiceOver, NVDA) and 200% browser zoom were not tested by hand; reflow is covered only by the 320 px checks. The research workspace and the screens in their empty, error and offline states are not scanned.
- **The tour** that opens on first use of a workspace was not scanned on its own.
- The chat check uses a recorded answer (`eval/cassettes/stack`); a recording is tied to the exact retrieved passages, so a change to retrieval settings or the demo documents needs a new recording (`E2E_CASSETTES=record`).
