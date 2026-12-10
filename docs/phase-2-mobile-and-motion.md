# Phase 2: Mobile layout, calmer motion, microphone

Status: **ready to implement**. Written 2026-12-10, after Phase 1 was merged (`bd853c7`).

This plan is written so that someone new to the codebase can follow it step by step. Every change names the file, what is there now, and what it should become. Do the workstreams in order, and don't add anything that isn't written here.

---

## 0. Before you start

1. **Start from an up-to-date `main`.** The local checkout may still be on the old `phase-1-stabilization` branch, which is already merged.
   ```bash
   git switch main && git pull
   npm install && npm install --prefix server
   ```
   Git itself (branches, commits, PRs) is up to the owner. Only run git commands when you are told to.
2. **Read `.cursor/rules.md`.** In short: readable code over clever code, Zod for validation, no over-engineering, and comments only where a line needs one (short, beside the line).
3. **The local `.env` points at the production database and the production Redis.** Never run the app, seeds, migrations or the Playwright tests with it. Appendix A shows how to run everything against throwaway local copies.
4. **Never print `.env`.** Don't `cat`, `source` or `eval` it. One line has a space after `=`, so shell-parsing it prints a secret to the terminal. Read values with the dotenv parser if you need them.
5. After every workstream, `npm run check` (lint and both typechecks) and `npm test` must pass.

---

## 1. What this phase delivers

| # | Problem today | Result after Phase 2 |
|---|---|---|
| 1 | On phones the dashboard's YouTube player is squashed to a strip. | The player is always 16:9 and as wide as its panel. On phones the first screen shows only the room board and the player. The todo strip sits just below, one scroll away. |
| 2 | On phones the sidebar is see-through. The dashboard shows through it and the text is hard to read. | Below 1024 px the sidebar is a solid card-coloured surface, like the bottom dock and the top-right bar. Desktop keeps its current look. |
| 3 | Opening and closing the sidebar is sluggish. | Opens in ≤ 220 ms and closes in ≤ 170 ms with smooth frames, on phone and desktop. |
| 4 | Too many decorative micro-animations across the app. | One set of motion rules (section 5), applied to every screen. Necessary motion stays; decoration goes. |
| 5 | The microphone button in rooms is greyed out. | A working microphone button sits to the right of the camera button. Others hear you, and you hear them. |

### Measured before (local production build, Chrome, 2026-12-10)

| What | Now | Target |
|---|---|---|
| Player at 390×844 (phone) | 328×150 px (2.19:1) | 16:9, about 330×186 px |
| Player at 768×1024 (tablet) | 678×208 px (3.26:1) | 16:9 |
| Player at 1024×768 (small laptop) | 652×150 px (4.35:1) | 16:9 |
| Todo strip on a 390×844 phone | fully visible on the first screen (y 555–715) | starts at or below the dock's top edge |
| Phone sidebar open, time to settle | 533 ms, with 11 frames over 25 ms | ≤ 220 ms, at most 1 frame over 25 ms |
| Phone sidebar close | 539 ms | ≤ 170 ms |
| Desktop sidebar collapse / expand | 521 / 495 ms, worst frame 167 ms | ≤ 220 ms |
| Global leaderboard, 100 rows | last row appears after 2.5 s (25 ms stagger per row) | all rows at once |

Why it happens:
- **Player:** below 1280 px the dashboard is a single column with no fixed height. The player's `h-full` / `flex-1` therefore resolve to nothing, and the iframe falls back to the browser's default height of 150 px.
- **Sidebar, slow:** the drawer uses a spring with a long settle tail. Every nav item re-mounts on each open with a staggered `blur()` filter animation, and the backdrop animates over a `backdrop-filter: blur`. On desktop, collapsing animates `width` with a spring while all the nav items unmount.
- **Sidebar, see-through:** the surface is `bg-muted/50` (50% alpha), and the backdrop sits *below* the top bar (z 132 vs 138). The top-right controls stay sharp and tappable while the drawer is open, and the navbar's ☰ icon shows through the drawer's ✕.
- **Todo blocks scrolling on phones:** the todo strip is a Motion `drag` element on every screen size. Motion sets `touch-action: none` on it, so a swipe that starts on the strip doesn't scroll the page.

---

## 2. Decisions (taken; change them here before starting if needed)

| # | Decision |
|---|---|
| D1 | **The player fix applies to the whole single-column layout (below 1280 px)**, not only phones, because tablets and small laptops show the same squashed player. Hiding the todo below the first screen applies to **phones only (below 640 px)**. |
| D2 | **On phones the first screen is the room board plus the player.** The board stretches to fill whatever height the 16:9 player leaves, so the todo strip starts just under the dock. No empty gap, no new components. |
| D3 | **The phone dock is pinned to the bottom of the screen.** Today it's attached to the bottom of the page, so on any page taller than the screen it scrolls out of view, taking the timer with it. Once the dashboard is taller than the screen, this would hide it on the dashboard too. |
| D4 | **The "drag the panel and it springs back" effect is removed** from the three dashboard panels (room board, player, todo strip). It is pure decoration, and on the todo strip it blocks scrolling on phones. |
| D5 | **Room audio follows the room session.** While you're in a room you hear people on every page, just as your camera keeps publishing on every page today. The navbar pill shows a mic icon while your mic is on, and its menu gets "Turn microphone off". |
| D6 | **Your microphone is off after a refresh.** The camera is still restored as before. A refresh never re-opens your mic on its own. |
| D7 | **No cap on microphones.** The 4-camera cap stays; audio is cheap. |
| D8 | **The login page's showcase animations are left alone.** That page is seen rarely and is a deliberate first impression. Everything inside the app follows section 5. |

---

## 3. WS1: Dashboard layout on small screens (M) → checkpoint CP1

Files:
- `app/(dashboard)/dashboard/page.tsx`
- `features/dashboard/components/youtube-embed-panel.tsx`
- `features/dashboard/components/todo-component.tsx`
- `features/dashboard/components/leaderboard.tsx`
- `app/(dashboard)/layout.tsx`
- `components/loading/dashboard-home-skeleton.tsx`
- delete `features/dashboard/components/video-player.tsx`

### 3.1 Page grid (`app/(dashboard)/dashboard/page.tsx`)

**The `#focus` wrapper.** Today it becomes a fixed-height, self-scrolling box from `md` (768 px) up. Make that happen only from `xl`, so below 1280 px the page flows and scrolls normally.

Replace these three classes:
```
md:h-full md:min-h-0 ... md:overflow-y-auto
```
with:
```
xl:h-full xl:min-h-0 ... xl:overflow-y-auto
```
Leave every other class on that element as it is.

**The grid** (the `div` holding `<Leaderboard>` and `<VideoPlayerWrapper>`). Replace its whole `className` with:
```
relative z-10 grid min-w-0 grid-cols-1 grid-rows-[1fr_auto] gap-4 overflow-x-hidden min-h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom,0px))] sm:min-h-0 sm:gap-6 md:gap-7 xl:min-h-[min(34rem,calc(100dvh-17rem))] xl:flex-1 xl:grid-rows-none xl:grid-cols-[minmax(0,1.9fr)_minmax(0,3.1fr)] xl:gap-8
```
What this does:
- `grid-rows-[1fr_auto]`: the board row takes the leftover height and the player row takes its natural 16:9 height. Use `1fr`, not `minmax(0,1fr)`: `1fr` never shrinks below the board's content, so a room with many members just makes the page longer.
- The phone `min-h` fills the screen between the top bar and the dock. With `9.5rem` the todo strip's top edge lands just under the dock's top edge on a 390×844 screen, and the safe-area term keeps that true on iPhones with a home bar. If the WS1 test (section 7) fails on the todo position, change only the `9.5rem`.
- `md:min-h-0 md:flex-1` are removed on purpose. `md:min-h-0` would cancel the phone `min-h` on larger screens, and the fill behaviour is only wanted at `xl`.
- Everything from `xl:` up is the same as today, so the desktop layout doesn't change.

**The todo wrapper.** Add `data-testid="dashboard-todo"` for the test. Keep its classes.

### 3.2 Player keeps 16:9 (`youtube-embed-panel.tsx`)

Only the dashboard branch changes (`isLibraryLayout === false`). The Library page branch stays as it is.

| Element | Now (dashboard branch) | Change to |
|---|---|---|
| Outer wrapper | `... pt-1.5 pb-3 sm:pl-2 sm:pr-1 sm:pt-2 sm:pb-4 lg:justify-end lg:pr-0.5` | Replace `lg:justify-end lg:pr-0.5` with `xl:justify-end xl:pr-0.5` |
| Panel frame (`m.div`) | `h-full min-h-0 min-w-0 max-h-full w-full shrink-0 sm:max-w-[min(100%,94vw)] lg:w-[min(100%,90%)]` | `min-h-0 min-w-0 w-full shrink-0 sm:max-w-[min(100%,94vw)] xl:h-full xl:max-h-full xl:w-[min(100%,90%)]` |
| Screen (the `bg-neutral-950` div) | `relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-neutral-950` | `relative flex aspect-video min-h-0 w-full items-center justify-center overflow-hidden bg-neutral-950 xl:aspect-auto xl:flex-1` |
| `iframe` | `h-full w-full` (dashboard) | `absolute inset-0 h-full w-full`, the same as the Library branch. Simplest: use it for both branches. |

Also turn the panel frame's `m.div` into a plain `div`. Remove `whileHover` and `transition={SPRING_HOVER}`, and drop the `SPRING_HOVER` import (WS3 rule M7).

Without a lecture, the screen is now a 16:9 black box with the `+` button in the middle, the same as on desktop. That's intended.

### 3.3 Todo strip (`todo-component.tsx`)

- Turn the outer `m.div` into a plain `div` and remove `whileHover`, `drag`, `dragConstraints`, `dragElastic`, `dragTransition` and `transition`. Also remove the `app-cursor-drag` class. This fixes page scrolling on phones (D4).
- Task blocks: turn the `m.div` with `initial / animate / transition={{ delay: i * 0.06, ... }}` into a plain `div` with the same `className` and `style`. Keep the inner `m.button` with its `whileTap`.
- Remove the now-unused imports (`SPRING_DRAG_RELEASE`, `SPRING_HOVER`).

### 3.4 Room board panel (`features/dashboard/components/leaderboard.tsx`)

- Turn the panel `m.div` into a plain `div`. Remove `whileHover`, `drag`, `dragConstraints`, `dragElastic`, `dragTransition` and `transition`, and the `app-cursor-drag` prefix.
- `allowPanelDrag` is then unused, so delete it. Also delete the imports that are left unused (`useMediaQuery`, `SPRING_DRAG_RELEASE`, `SPRING_HOVER`; keep `m` if the file still uses it elsewhere).
- No sizing changes are needed. The panel is already `h-full` all the way down, so it stretches to the grid row on its own. Check it in the browser at 390×844: the room board should reach down to the player with no gap.

### 3.5 Phone dock pinned to the screen (`app/(dashboard)/layout.tsx`)

On the dock container `div`, replace:
```
pointer-events-none absolute inset-x-0 bottom-0 z-40 ... sm:fixed sm:inset-x-0 sm:bottom-0 sm:pb-4
```
with:
```
pointer-events-none fixed inset-x-0 bottom-0 z-40 ... sm:pb-4
```
In other words, `absolute` becomes `fixed`, and the now-duplicate `sm:fixed sm:inset-x-0 sm:bottom-0` are dropped. Keep everything else. The scroll area already reserves room for the dock (`pb-[calc(env(safe-area-inset-bottom,0px)+6.75rem)]`), so content never hides behind it.

Also, on the hover-reveal `div` inside it, change `duration-200 [transition-timing-function:cubic-bezier(0.2,0,0,0.1)]` to `duration-150 [transition-timing-function:cubic-bezier(0.2,0,0,1)]`. The old curve crawls at the end, which reads as lag (WS3 rule M3).

### 3.6 Skeleton matches the new layout (`dashboard-home-skeleton.tsx`)

The skeleton uses two columns even on phones. Make it follow the new layout:

| Element | Now | Change to |
|---|---|---|
| Outer wrapper (line ~10) | `flex h-full min-h-0 w-full flex-col gap-6 overflow-hidden px-5 ...` | Replace `h-full` with `xl:h-full` and `overflow-hidden` with `xl:overflow-hidden`. Keep the rest. |
| Grid (line ~12) | `grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1.9fr)_minmax(0,3.1fr)] gap-6 sm:gap-7 md:gap-8` | `grid min-h-0 min-w-0 grid-cols-1 gap-6 sm:gap-7 md:gap-8 xl:flex-1 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,3.1fr)]` |
| Board block (line ~13) | `` `app-shimmer-block min-h-0 ${PANEL_TEXTURE} p-2.5` `` | Replace `min-h-0` with `min-h-[14rem] xl:min-h-0` |
| Player block's inner box (line ~20) | `h-full min-h-[8rem] rounded-xl ...` | `aspect-video rounded-xl ... xl:aspect-auto xl:h-full xl:min-h-[8rem]` |

### 3.7 Delete the unused player

`features/dashboard/components/video-player.tsx` isn't imported anywhere. Confirm with `grep -rn "components/video-player'" app components features` (the only match should be `video-player-wrapper`), then delete the file. It also contains motion code WS3 would otherwise have to edit.

**CP1 done when:** the WS1 Playwright test (section 7) passes at 390×844, 360×740, 768×1024 and 1024×768, and at 1280×800 the dashboard looks exactly like before (compare screenshots).

---

### 3.8 Feels native on a phone (added after the Emil Kowalski review)

- `app/layout.tsx`: a `viewport` export with `viewportFit: 'cover'`. Without it every `env(safe-area-inset-*)` above is 0. In landscape, `body` pads itself by the side insets and the phone drawer by the left inset.
- `app/globals.css`: no tap highlight; `overscroll-behavior: none` on `html` and `body` (pull-to-refresh would reload you out of a room); `touch-action: manipulation` on buttons and links; no text selection on a long press of a button; inputs are 16px on touch screens so iOS doesn't zoom in; the CTA hover only applies to a mouse.
- `components/theme-provider.tsx`: sets `<meta name="theme-color">` to the page background whenever the theme changes. It's set from the app's theme, not per OS scheme, because people pick the theme in the app.

## 4. WS2: Sidebar (M) → checkpoint CP2

File: `components/sideBar.tsx`, plus `lib/ui-motion.ts` for the first step. The sidebar is a drawer below `lg` (1024 px) and a docked rail from `lg` up; `lgUp` tells you which.

### 4.0 First: the new motion tokens (`lib/ui-motion.ts`)

WS2 uses the tokens that section 5.2 defines, so add them now and leave the old exports in place until WS3:
- Change `EASE_OUT` to `[0.2, 0, 0, 1] as const` and `EASE_IN` to `[0.4, 0, 1, 1] as const`. Existing animations that use them get slightly snappier, which WS3 wants anyway.
- Add `ENTER`, `EXIT` and `QUICK` exactly as written in 5.2.
- Leave `DURATION`, `EASE_OUT_SMOOTH`, `SPRING_*` and `TAP_SCALE` alone for now. WS3 removes them.

### 4.1 Solid surface below 1024 px

On the `m.aside` className, replace:
```
bg-muted/50 bg-[image:var(--panel-texture-image)] bg-[length:340px_340px]
```
with:
```
bg-card lg:bg-muted/50 lg:bg-[image:var(--panel-texture-image)] lg:bg-[length:340px_340px]
```
Dark mode is already opaque (`--panel-texture-bg` has no alpha), so leave `dark:bg-[color:var(--panel-texture-bg)]` as it is. `bg-card` is the same surface the dock buttons and the top-right bar use, at full opacity.

### 4.2 Backdrop covers the top bar, no blur

The backdrop `m.button` (`key="mobile-sidebar-backdrop"`):
- className: `fixed inset-0 z-[132] bg-background/48 backdrop-blur-[5px] dark:bg-background/52 lg:hidden` → `fixed inset-0 z-[139] bg-black/30 dark:bg-black/50 lg:hidden`. z 139 sits above the top bar (138) and below the drawer (140), so tapping anywhere outside the drawer closes it.
- `transition`: `{ duration: DURATION.fast, ease: EASE_OUT }` → `QUICK`, and add `exit={{ opacity: 0, transition: EXIT }}` (tokens from section 5.2).

### 4.3 Fast drawer and rail motion

Add these constants above the component (tokens from section 5.2):
```ts
const DRAWER_OPEN = { duration: 0.2, ease: EASE_OUT };
const DRAWER_CLOSE = { duration: 0.15, ease: EASE_IN };
const RAIL = { duration: 0.18, ease: EASE_OUT };
```
On `m.aside`, replace the `transition={lgUp ? {spring} : {spring}}` with:
```tsx
transition={lgUp ? RAIL : mobileNavOpen ? DRAWER_OPEN : DRAWER_CLOSE}
```
`animate` stays as it is (`x` for the drawer, `width` for the rail). The desktop rail is the one place where animating `width` is allowed (rule M5), because the page beside it has to reflow.

### 4.4 Nav contents stay mounted, with no entrance animation

This is the main fix for sluggishness: nothing should mount or animate when the drawer opens.

- Delete `containerVariants`, `itemVariants` and `itemExit`.
- Remove the `<AnimatePresence>` around `{revealNavLinks && (...)}`. Always render the contents, as a plain `div`:
  ```tsx
  <div
    inert={!revealNavLinks}
    className={
      'flex w-[13rem] flex-1 flex-col overflow-hidden px-2.5 pb-4 transition-opacity duration-100 ' +
      (lgUp && !isOpen ? 'pointer-events-none opacity-0' : 'opacity-100')
    }
  >
  ```
  - `inert` (supported by React 19) keeps the links out of the tab order and away from screen readers while the drawer is closed or the rail is collapsed.
  - `w-[13rem]` keeps the contents at full width while the rail animates. The rail's `overflow-hidden` clips them, so the text never re-wraps mid-animation.
  - The fade only happens on the desktop rail, where the labels have to disappear. On phones the whole drawer slides in and out, so its contents stay fully visible.
- Inside it, turn every `m.p` / `m.div` that used `variants` and `exit` into a plain `p` / `div`. That's the greeting, each nav item wrapper, and the white-noise wrapper. Nav item wrappers lose their `whileTap` too: the link's hover background is the feedback.
- "Create New" button: remove `variants`, `exit` and `whileHover`; keep its `whileTap`.
- The header toggle button: keep its `(lgUp || mobileNavOpen) &&` condition. Remove the inner `<AnimatePresence mode="wait">`, the two blurred `m.span`s and the `mobile-close` span, and render the icon directly:
  ```tsx
  {lgUp && !isOpen ? <Menu size={16} strokeWidth={1.5} /> : <X size={16} strokeWidth={1.5} />}
  ```

### 4.5 Create-room modal (same file)

Apply the modal pattern from section 5.3. The "Public room" switch knob's spring `{ type: 'spring', stiffness: 400, damping: 28 }` becomes `QUICK`.

**CP2 done when:** the WS2 Playwright tests pass (solid drawer, backdrop covers the top bar, settle times within the targets in section 1). Check by eye, in light and dark mode at 390×844, that nothing shows through the drawer. At 1280×800, check that collapse/expand looks the same as before, only faster.

---

## 5. WS3: Motion across the app (L) → checkpoint CP3

### 5.1 The rules

Sources:
- Linear's design posts frame the goal as a calm interface: *"Don't compete for attention you haven't earned"*, and *"If most people don't immediately notice what changed, that's probably a good sign"* ([behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh)); *"reduce visual noise"* ([how we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)). They don't publish timings.
- The concrete rules come from Emil Kowalski, previously a design engineer at Linear: decide by how often people see an animation, never animate frequent or keyboard-driven actions, stay *"under 300ms"*, prefer ease-out, and animate `transform` and `opacity` ([you don't need animations](https://emilkowal.ski/ui/you-dont-need-animations), [great animations](https://emilkowal.ski/ui/great-animations)).

| # | Rule |
|---|---|
| M1 | **Frequency decides.** Anything people do many times a day changes instantly: nav links, hover, icon toggles (theme, sound, menu/close), tab and period switches, list refreshes, panel swaps. A plain CSS colour/background transition up to 150 ms is fine. |
| M2 | **Motion is allowed only for:** surfaces that open and close (drawer, modal, dropdown, popover); things that change position (sidebar collapse, room tiles joining, leaving or reordering); live status (pulsing dots). |
| M3 | **Durations:** modal enter 200 ms, exit 120 ms; dropdowns and small swaps 150 ms; press 160 ms; on-screen moves 220 ms; drawer 300 ms in / 200 ms out. Only the drawer goes over 250 ms. Exits are faster than enters. |
| M4 | **Tweens, not springs, and never ease-in.** Enters *and* exits use `EASE_OUT` (`cubic-bezier(0.23, 1, 0.32, 1)`); ease-in starts slow, exactly when people are watching. Things already on screen that move or resize (sidebar rail, room tiles reflowing) use `EASE_IN_OUT` (`0.77, 0, 0.175, 1`). The phone drawer uses the iOS curve `EASE_DRAWER` (`0.32, 0.72, 0, 1`). Springs settle with a long tail (the drawer's measured 530 ms). The one exception is the dock's hover magnification, which follows the pointer. |
| M5 | **Only `transform` and `opacity`.** Never animate `filter` (blur), `width`, `height`, `top`, `left`, `margin`, `padding` or `box-shadow`. The one exception is the desktop sidebar width (WS2). |
| M6 | **No entrance staggers or per-item delays.** Lists appear at once. |
| M7 | **No `whileHover`** (lift, scale, rotate) and no hover `translate` in the app. Hover feedback is colour or background only. |
| M8 | **Never `AnimatePresence mode="wait"`.** It plays the exit and then the enter, doubling the time. Swap instantly, or fade the new content in (enter only). |
| M9 | **Press feedback may stay.** `whileTap` with a scale of 0.95–0.98 (0.95 for small icon buttons, 0.98 for full-width rows), timed by the `PRESS` tween set as the `MotionConfig` default. Don't add it anywhere new. |
| M12 | **Popovers grow from their trigger** (`origin-top-right` for menus anchored right). Modals stay centred. |
| M13 | **Leaving never blocks.** Every exiting overlay, menu or row gets `pointerEvents: 'none'` in its `exit`, so a tap during the fade reaches the page. A drawer's backdrop uses the drawer's own timing. |
| M10 | **Respect the OS "reduce motion" setting** for every Motion animation (5.4). |
| M11 | **Kept as they are:** dock magnification on desktop hover, live-dot pulses, the skeleton shimmer, Sonner toasts, the todo "slice" effect on completing a task (once per task), and the login page (D8). |

### 5.2 Motion tokens (`lib/ui-motion.ts`)

Revised after a review against Emil Kowalski's skills (github.com/emilkowalski/skills): no ease-in anywhere, stronger curves, and a tween default for press feedback. The file is:
```ts
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

export const ENTER = { duration: 0.2, ease: EASE_OUT };  // modals, panels
export const EXIT = { duration: 0.12, ease: EASE_OUT };  // faster than arriving
export const QUICK = { duration: 0.15, ease: EASE_OUT }; // dropdowns, toggles, inline messages
export const PRESS = { duration: 0.16, ease: EASE_OUT }; // press feedback, MotionConfig default
export const MOVE = { duration: 0.22, ease: EASE_IN_OUT }; // rail, tiles reflowing
```
`app/globals.css` sets Tailwind's `--ease-out` and `--ease-in-out` to the same curves, so CSS transitions match.
WS2 already added the new values (4.0). Now delete the old exports so the file is exactly the above. `DURATION`, `EASE_OUT_SMOOTH`, `SPRING_SNAP`, `SPRING_HOVER`, `SPRING_DRAG_RELEASE` and `TAP_SCALE` are gone on purpose. Run `npm run typecheck`: every error is a place listed in 5.5 that still needs updating.

### 5.3 Shared patterns

**Modal** (backdrop plus panel):
```tsx
// backdrop / overlay
initial={{ opacity: 0 }}
animate={{ opacity: 1 }}
exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
transition={QUICK}

// panel
initial={{ opacity: 0, y: 8, scale: 0.985 }}
animate={{ opacity: 1, y: 0, scale: 1 }}
exit={{ opacity: 0, y: 4, scale: 0.985, transition: EXIT }}
transition={ENTER}
```
**Dropdown / popover** (plus an `origin-*` class pointing at the trigger):
```tsx
initial={{ opacity: 0, y: -4, scale: 0.98 }}
animate={{ opacity: 1, y: 0, scale: 1 }}
exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
transition={QUICK}
```
**Inline message** (error text appearing under a field): `initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: EXIT }} transition={QUICK}`. No `y`.

**Instant swap** (replaces every `mode="wait"`): remove the `AnimatePresence` and render the right branch directly. If a swap feels too abrupt, give only the *incoming* element `initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={QUICK}`.

**Switch knob:** keep `animate={{ x: ... }}`, with `transition={QUICK}` instead of a spring.

### 5.4 Respect "reduce motion" (`components/motion-provider.tsx`)

```tsx
import { LazyMotion, MotionConfig, domMax } from 'motion/react';
// ...
return (
  <MotionConfig reducedMotion="user" transition={PRESS}>
    <LazyMotion features={domMax}>{children}</LazyMotion>
  </MotionConfig>
);
```
With this, Motion skips transform animations for people who turned on "reduce motion" in their OS. Leave the joke "Reduced motion" toggle in Settings as it is.

### 5.5 File-by-file changes

Line numbers are from `bd853c7`; search for the quoted code if they've shifted.

| File | Change |
|---|---|
| `components/sideBar.tsx` | Done in WS2. |
| `features/dashboard/components/youtube-embed-panel.tsx`, `todo-component.tsx`, `leaderboard.tsx` | Done in WS1. |
| `features/dashboard/components/room-leaderboard-carousel.tsx` (~170–195) | Keep `AnimatePresence mode="popLayout"` and `layout="position"`: tiles joining, leaving and reordering is real information. In `transition`, remove `delay: i * 0.03`, use `...ENTER`, and change `layout: { type: 'spring', duration: 0.35, bounce: 0 }` to `layout: ENTER`. Exit: `{ opacity: 0, scale: reduceMotion ? 1 : 0.96, transition: EXIT }`. Remove `whileHover`. |
| `components/room/room-client.tsx` (~266–387) | Remove `<AnimatePresence mode="wait">`. The focused view and the grid become plain `div`s with the same classes. The focused view may keep an enter-only fade (`initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={QUICK}`). |
| `components/room/active-room-pill.tsx` | Pill: `transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }}` → `ENTER`, with `exit={{ opacity: 0, y: offset, transition: EXIT }}`. Menu: dropdown pattern. |
| `components/room/room-menu.tsx` | Dropdown pattern. |
| `components/room/room-settings-modal.tsx` | Modal pattern. |
| `components/room/join-room-screen.tsx` | Keep the one-time entrance, with `transition={ENTER}`. |
| `components/profileDropdown.tsx` | Menu: dropdown pattern. Items: remove `initial`, `animate` and `transition` (`delay: i * 0.03`) from each `m.button`; keep `whileTap`. |
| `components/theme-toggle.tsx` | Remove `<AnimatePresence mode="wait">` and the blurred `m.span`s. Render `<Moon .../>` or `<Sun .../>` inside a plain `span` with the same classes. Leave the rest of the file alone. |
| `components/white-noise-sidebar-section.tsx` (~127–145) | Replace the two nested animated `m.div`s (opacity and `scaleY`) with one `m.div`: `initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: EXIT }} transition={QUICK}`. |
| `components/settings/settings-client.tsx` | Switch knob (~93): `transition={QUICK}`. Both `AnimatePresence initial={false} mode="wait"` blocks (~308, ~397, with blur and spring): instant swap. |
| `components/profile/profile-header-editor.tsx` | ~160: remove `whileHover`. ~172: remove `transition-transform duration-200 group-hover:-rotate-12 group-hover:translate-x-[1px]` from the icon. ~176–178: remove the animated underline `m.span` (hover `scaleX` keyframes) entirely. ~187–205: modal pattern. |
| `components/profile/avatar-crop-modal.tsx` | Modal pattern (`SPRING_SNAP` → `ENTER`, `DURATION.fast` → `QUICK`). |
| `components/timer/study-timer-inactivity-guard.tsx` | Modal pattern. |
| `features/dashboard/components/profile-modal.tsx` | ~213–244: modal pattern. Its panel has no `exit` today; add the pattern's `exit`. ~118: remove `hover:scale-[1.03]` from the heatmap squares (and `transform` from that element's `transition-[...]` list). |
| `app/(dashboard)/dashboard/todo/todo-workspace-client.tsx` | ~399: remove `whileHover` and its `transition`. ~465–470: remove `whileHover={{ rotate: -18 ... }}` and its spring `transition`. ~476–481: remove the hover underline `m.span`. `AnimatedTrashIcon` (~55–70): make it static (`m.svg` → `svg`, `m.g` → `g`, drop `animate` and `transition`), and remove `hoveredDeleteId` with its `onHoverStart` / `onHoverEnd`. Keep the slice effect (~501–510) (M11). ~598–620: modal pattern. |
| `app/(dashboard)/leaderboard/leaderboard-client.tsx` (~328–380) | Period/scope switch: remove `<AnimatePresence mode="wait">`, and turn `m.ol` into `<ol key={...}>` with the same classes. Rows: `m.li` → `li` with no `initial`, `animate` or `transition` (this is the 2.5 s stagger). Keep the row `m.button`'s `whileTap`. Leave the `AnimatePresence` around `ProfileModal` (~482) as it is; that modal changes in its own file. |
| `app/(dashboard)/rooms/rooms-client.tsx` | Room card (~61–67): `m.div` → `div`, without the stagger. In the card's className, replace `transition-[box-shadow,transform] duration-200 hover:-translate-y-px` with `transition-shadow duration-150`. Error text (~231–236): inline message pattern. |
| `components/library/library-client.tsx` | List items (~297–300): `transition={ENTER}`, `exit={{ opacity: 0, transition: EXIT }}` (no `y` on exit). ~531–548: modal pattern. |
| `components/floatingDock.tsx` | Keep the magnification springs (M4 exception). Tooltip `span`s: `duration-200 [transition-timing-function:cubic-bezier(0.2,0,0,0.1)]` → `duration-150 [transition-timing-function:cubic-bezier(0.2,0,0,1)]`. |
| `app/(dashboard)/profile/page.tsx` (~315) | Chart bars: remove `transition-[height] duration-300` (M5). |
| `components/landing-card-stack.tsx`, `components/testimonial-animated-tooltip.tsx` | No change (D8, login page). |

### 5.6 Self-check

When WS3 is finished, each of these should print only the lines noted:
```bash
grep -rn "whileHover" app components features             # only landing-card-stack, testimonial-animated-tooltip
grep -rn 'mode="wait"' app components features            # nothing
grep -rn "filter: 'blur" app components features          # only landing-card-stack
grep -rnE "staggerChildren|delay: (i|index) \*" app components features  # nothing
grep -rn "type: 'spring'" app components features         # only landing-card-stack, testimonial-animated-tooltip
grep -rn "dragConstraints" app components features        # nothing
grep -rnE "hover:-?(translate|scale|rotate)" app components features  # only floatingDock (its tooltips)
```

**CP3 done when:** the checks above pass, `npm run check` and `npm test` pass, and a click-through of every page (dashboard, leaderboard, rooms, a room, library, todo, profile, settings, every modal and menu) shows nothing that drifts, bounces, blurs or makes you wait.

---

## 6. WS4: Microphone in rooms (L) → checkpoint CP4

How it works today: LiveKit carries video. The socket server tracks who has their camera on (`camera:set` / `presence:camera`), and a browser only connects to LiveKit when someone's video is worth showing. The microphone follows the same design:

- The socket server tracks `mic` per member and broadcasts it, so everyone knows when there is someone to listen to.
- A browser connects to LiveKit when its own camera or mic is on, when anyone else's mic is on, or when it's on the room page and someone's camera is on.
- Remote audio is played by one hidden `<audio>` element per speaker, mounted in `ActiveRoomProvider`, so you keep hearing the room on every page (D5).

The protocol change is additive, so **`PROTOCOL_VERSION` stays 2**. Old tabs ignore the new `mic` field and event. A new tab talking to a not-yet-updated socket server gets a timeout on `mic:set` and shows an error toast. That window only lasts while Vercel and Render are both deploying the same merge.

### 6.1 Protocol (`shared/realtime-protocol.ts`)

- `RoomMember`: add `mic: boolean;` after `camera`.
- `RoomEvent`: add `| { type: 'presence:mic'; roomId: string; userId: string; mic: boolean }`.
- `ClientToServerEvents`: add
  ```ts
  'mic:set': (payload: { roomId: string; on: boolean }, ack: (reply: Reply) => void) => void;
  ```
- `ServerToClientEvents`: add `'presence:mic': (payload: RoomEventPayload<'presence:mic'>) => void;`

Then run `npm run check`. Every "property `mic` is missing" error is a place that builds a `RoomMember`. Add `mic: false` there, or the real value where the server knows it. Known places: `server/src/rooms/state.ts`, `app/room/[code]/page.tsx` (~83), and test fixtures.

### 6.2 Socket server

`server/src/rooms/presence.ts`:
- `Participation`: add `mic: boolean`. `join()` creates the session with `camera: false, mic: false`.
- Add, next to `setCamera`:
  ```ts
  setMic(userId: string, socketId: string, roomId: string, on: boolean): 'ok' | 'not_in_room' {
    const current = this.get(userId);
    if (current?.socketId !== socketId || current.roomId !== roomId) return 'not_in_room';
    current.mic = on;
    return 'ok';
  }
  ```
- `room()` also returns `mics: Set<string>`, filled the same way as `cameras`.

`server/src/rooms/state.ts`: `const { online, cameras, mics } = presence.room(roomId);` and `mic: mics.has(user.id),`.

`server/src/events.ts`:
- Rename `cameraSchema` to `mediaSchema` (same shape) and use it for both handlers.
- Replace `announceCameraOff(roomId, userId)` with one helper that turns off whatever the ending session had on:
  ```ts
  function announceMediaOff(userId: string, session: Participation) {
    const { roomId } = session;
    if (session.camera) io.to(audience(roomId)).emit('presence:camera', { roomId, userId, camera: false });
    if (session.mic) io.to(audience(roomId)).emit('presence:mic', { roomId, userId, mic: false });
  }
  ```
  Use it in two places:
  - `announceOffline`: replace `if (session.camera) announceCameraOff(roomId, userId);` with `announceMediaOff(userId, session);`.
  - `room:join`: replace `else if (replaced.camera) announceCameraOff(roomId, userId);` with `else announceMediaOff(userId, replaced);`.
- New handler after `camera:set`:
  ```ts
  handle('mic:set', mediaSchema, async ({ roomId, on }) => {
    const result = presence.setMic(userId, socket.id, roomId, on);
    if (result !== 'ok') return fail(result);
    io.to(audience(roomId)).emit('presence:mic', { roomId, userId, mic: on });
    return { ok: true };
  });
  ```
  There's no cap (D7).

### 6.3 LiveKit token (`app/api/rooms/[code]/video/token/route.ts`)

`canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],` and delete the "study rooms have no audio" comment. Update the trailing file comment to "(camera and microphone)". No LiveKit console changes are needed.

### 6.4 Error messages

Rename `lib/camera-errors.ts` to `lib/media-errors.ts` and generalise it:
```ts
export function mediaErrorMessage(error: unknown, device: 'camera' | 'microphone'): string {
  const name = device === 'camera' ? 'Camera' : 'Microphone';
  switch (error instanceof Error ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return `${name} blocked: allow it from the address bar`;
    case 'NotReadableError':
    case 'AbortError':
      return `${name} is in use by another app or tab`;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `No ${device} found`;
    default:
      return `Could not start your ${device}`;
  }
}
```
The camera messages stay word-for-word the same. Update the import in `use-room-media.ts`.

### 6.5 Media hook (`components/room/use-room-media.ts`)

- **Options:** add `publishMic: boolean` and `onMicError: (message: string) => void`. Keep them in refs (`publishMicRef`, `onMicErrorRef`), updated in the same effect as the camera refs.
- **New state:**
  ```ts
  const [audioTracks, setAudioTracks] = useState<Record<string, RemoteAudioTrack>>({});
  const [localMic, setLocalMic] = useState(false);
  const [canPlayAudio, setCanPlayAudio] = useState(true);
  ```
  (`import type { RemoteAudioTrack, Room, VideoTrack } from 'livekit-client'`.)
- **Room options:** add `audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },`.
- **`sync()`:** after the camera loop, collect audio from remote participants only. Your own mic is never played back, to avoid echo:
  ```ts
  const nextAudio: Record<string, RemoteAudioTrack> = {};
  for (const participant of room.remoteParticipants.values()) {
    const mic = participant.getTrackPublication(lk.Track.Source.Microphone);
    if (mic?.audioTrack && !mic.isMuted) nextAudio[participant.identity] = mic.audioTrack;
  }
  const ownMic = room.localParticipant.getTrackPublication(lk.Track.Source.Microphone);
  setAudioTracks(nextAudio);
  setLocalMic(Boolean(ownMic?.track && !ownMic.isMuted));
  ```
  If TypeScript types `mic.audioTrack` as the wider `AudioTrack`, cast it with `as RemoteAudioTrack`. It is always remote in this loop.
- **Events:** add `.on(lk.RoomEvent.AudioPlaybackStatusChanged, () => setCanPlayAudio(room.canPlaybackAudio))`. After a successful `connect`, call `setCanPlayAudio(room.canPlaybackAudio)` as well.
- **`disconnect()` and the `Disconnected` handler:** also reset `audioTracks` to `{}`, `localMic` to `false` and `canPlayAudio` to `true`.
- **503 path:** besides the camera error, `if (publishMicRef.current) onMicErrorRef.current('Microphone is not available right now');`.
- **Publishing the mic:** add a second effect, a copy of the camera one, on the **same** `publishQueueRef` so camera and mic changes run one at a time:
  ```ts
  useEffect(() => {
    if (!connectedRoom) return;
    publishQueueRef.current = publishQueueRef.current.then(async () => {
      if (roomRef.current !== connectedRoom) return;
      const { localParticipant } = connectedRoom;
      try {
        const lk = await loadLiveKit();
        if (publishMicRef.current) {
          await localParticipant.setMicrophoneEnabled(true);
        } else {
          const mic = localParticipant.getTrackPublication(lk.Track.Source.Microphone);
          // stopping the track also turns the browser's mic indicator off
          if (mic?.track) await localParticipant.unpublishTrack(mic.track, true);
        }
      } catch (error) {
        console.warn('[audio] microphone failed', error);
        if (publishMicRef.current) onMicErrorRef.current(mediaErrorMessage(error, 'microphone'));
      }
    });
  }, [connectedRoom, publishMic]);
  ```
- **Starting audio:** add `const startAudio = useCallback(() => void roomRef.current?.startAudio(), []);`.
- **Return** `{ status, tracks, audioTracks, localMic, canPlayAudio, startAudio, weakIds, retry }`, and update the hook's comment to "publishes our camera and microphone and exposes everyone's video and audio".

### 6.6 Playing remote audio (new `components/room/room-audio.tsx`)

```tsx
'use client';

import { useEffect, useRef } from 'react';
import type { RemoteAudioTrack } from 'livekit-client';

function AudioTrackPlayer({ userId, track }: { userId: string; track: RemoteAudioTrack }) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return <audio ref={ref} autoPlay data-room-audio={userId} />;
}

/** Plays everyone else's microphone, on whatever page you're on. */
export default function RoomAudio({ tracks }: { tracks: Record<string, RemoteAudioTrack> }) {
  return (
    <div hidden>
      {Object.entries(tracks).map(([userId, track]) => (
        <AudioTrackPlayer key={userId} userId={userId} track={track} />
      ))}
    </div>
  );
}
```

### 6.7 Session provider (`components/room/active-room-provider.tsx`)

Mirror the camera state for the mic, with these differences: no cap error, and no sessionStorage persistence (D6).

- **State and refs:** `micOn`, `micPending`, `micError`, `micRef`.
- **`applyMic(on)`:** `micRef.current = on; setMicOn(on);`. It does **not** call `persist()`.
- **`showMicError(message)`:** `setMicError(message); toast.error(message, { id: 'mic-error' });`.
- **`claimMic()`:** like `claimCamera`, but emits `'mic:set'`. On `reply.ok` → `applyMic(true)`. Otherwise → `applyMic(false)` and `showMicError('Could not turn your microphone on. Try again.')`.
- **`releaseMic()`:** `applyMic(false)`, then emit `'mic:set'` with `on: false` (same shape as `releaseCamera`).
- **`toggleMic()`:** like `toggleCamera`. If not live, return. Clear the error. If on, release. If `!window.isSecureContext || !navigator.mediaDevices`, call `showMicError('Microphone needs HTTPS')`. Otherwise claim.
- **`join()`:** after the camera re-claim line, add `if (micRef.current) void claimMic();`. This handles socket reconnects; the server resets presence on every join.
- **`end()`, `enter()` and the `session:replaced` handler:** also set `micRef.current = false` and `setMicOn(false)`. In `end()` and `enter()`, also `setMicError(null)`.
- **`join()`'s `not_member` branch:** next to `applyCamera(false)`, add `applyMic(false)`.
- **Socket handlers:** add `'presence:mic': (p: { roomId: string; userId: string; mic: boolean }) => dispatch({ type: 'presence:mic', ...p }),`.
- **`onMicError` for the hook:** `releaseMic(); showMicError(message);`.
- **LiveKit connection:**
  ```ts
  const othersOnMic = session.members.some((m) => m.mic && m.id !== session.selfId);
  const media = useRoomMedia({
    roomCode: /* unchanged */,
    wanted: cameraOn || micOn || othersOnMic || (viewing && othersOnCamera),
    publishCamera: cameraOn,
    publishMic: micOn,
    onCameraError,
    onMicError,
  });
  const micStarting = micPending || (micOn && !media.localMic && media.status !== 'error');
  ```
  LiveKit's `adaptiveStream` (already on) pauses video nobody is looking at. Staying connected just to listen therefore doesn't download video while you're on other pages.
- **Browser blocked autoplay** (most often after a refresh, before any tap):
  ```ts
  const audioBlocked = !media.canPlayAudio && Object.keys(media.audioTracks).length > 0;
  useEffect(() => {
    if (!audioBlocked) {
      toast.dismiss('room-audio');
      return;
    }
    toast('Your browser paused the room audio', {
      id: 'room-audio',
      duration: Infinity,
      action: { label: 'Play', onClick: media.startAudio },
    });
  }, [audioBlocked, media.startAudio]);
  ```
- **Context value:** add `micOn`, `micStarting`, `micError` and `toggleMic` (and to the `useMemo` deps and `ActiveRoomContextValue`).
- **Render:** `{children}<RoomAudio tracks={media.audioTracks} />`.

`lib/room-session.ts` (reducer):
- `presence:online` also clears the mic: `mic: event.online && member.mic`.
- New case: `case 'presence:mic': return { ...member, mic: event.mic };`.

### 6.8 Buttons and indicators

**`room-leaderboard-carousel.tsx`:**
- Rename the `SelfCamera` type to `SelfMediaToggle` (same fields), and add a `selfMic?: SelfMediaToggle` prop next to `selfCamera`.
- `RoomTimerMember`: add `mic?: boolean;` after `online?`, with the same comment style: `/** Microphone on. Only set in the room view. */`.
- On each tile `m.div`, add `data-mic={member.mic === undefined ? undefined : member.mic ? 'on' : 'off'}`.
- Your own tile: change the controls wrapper to `absolute right-1 top-1 z-20 flex gap-1`. Inside it go the existing camera button, **then** a mic button with the same classes. The mic sits to the right of the camera:
  ```tsx
  {selfMic ? (
    <m.button
      type="button"
      whileTap={{ scale: 0.92 }}
      disabled={selfMic.starting}
      onClick={(e) => { e.stopPropagation(); selfMic.onToggle(); }}
      className={/* same classes as the camera button */}
      aria-label={selfMic.on ? 'Turn microphone off' : 'Turn microphone on'}
      title={selfMic.on ? 'Microphone on, click to turn off' : 'Microphone off, click to turn on'}
    >
      {selfMic.starting ? (
        <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-white/70" />
      ) : selfMic.on ? (
        <Mic size={15} strokeWidth={1.85} />
      ) : (
        <MicOff size={15} strokeWidth={1.85} />
      )}
    </m.button>
  ) : null}
  ```
  Render the wrapper when `isSelf && (selfCamera || selfMic)`.
- Other people's tiles: when `!isSelf && member.mic`, show a small badge where your own controls would be:
  ```tsx
  <span
    className="absolute right-1.5 top-1.5 z-20 flex h-5 w-5 items-center justify-center rounded-full bg-[#161925]/58 text-white"
    title="Microphone on"
  >
    <Mic size={11} strokeWidth={2} aria-label="Microphone on" />
  </span>
  ```

**`components/room/room-client.tsx`:**
- `board.members` map: add `mic: member.mic,`.
- Add `const toggleMic = () => { play('tap'); session.toggleMic(); };`.
- Pass `selfMic` exactly like `selfCamera` (only when `status === 'live'`): `{ on: session.micOn, starting: session.micStarting, error: session.micError, onToggle: toggleMic }`.
- Focused view control bar (~323–357): delete the disabled mic button. Move the `focused.id === currentUserId` condition up so it wraps the whole bar (when you focus someone else's tile there is no bar). Inside it, the camera button comes **first** and the new mic button **second**, both in the existing round style (copy the camera `m.button`):
  - aria-labels "Turn microphone on" / "Turn microphone off"
  - icons `Mic` / `MicOff`
  - the pulse span while `session.micStarting`
- Import `MicOff`.

**`components/room/active-room-pill.tsx`:**
- Take `micOn` and `toggleMic` from `useActiveRoom()`.
- After the `Video` icon in the link, add `{micOn ? <Mic size={12} strokeWidth={2} className="shrink-0 text-muted-foreground" aria-label="Microphone on" /> : null}`.
- In the menu, after "Turn camera off", add the same kind of item for the mic, labelled **"Turn microphone off"** with a `MicOff` icon, shown when `micOn`.

### 6.9 Docs

- `README.md`: mention voice in the rooms feature line, and that LiveKit is connected while anyone in the room has a camera or mic on.
- Free-tier note for the owner (put it in the PR description, not the README): listeners now connect while anyone's mic is on, so a 4-person room with one open mic for two hours uses 480 participant-minutes.

**CP4 done when:** the WS4 unit, integration and Playwright tests pass (section 7), and a manual two-browser check works. Turn on your mic: the other browser hears you and shows the mic badge. Go to the dashboard: they still hear you, and the pill shows the mic. Turn it off from the pill. Refresh with the mic on: you come back muted.

---

## 7. Tests (written alongside each workstream)

Unit and integration tests run with `npm test` and need no infrastructure. Playwright tests need the local setup in Appendix A.

### Unit and integration (`tests/`)

| File | Add |
|---|---|
| `tests/unit/room-presence.test.ts` | `setMic` returns `not_in_room` for the wrong socket or room; `room().mics` lists people with mic on; `join()` starts with the mic off; the mic isn't capped (five users can all turn it on). |
| `tests/unit/room-session.test.ts` | `presence:mic` sets `mic`; `presence:online` with `online: false` clears both `camera` and `mic`. Add `mic: false` to the `member()` fixture. |
| `tests/integration/socket-protocol.test.ts` | New `describe('microphone')`: `mic:set` broadcasts `presence:mic` to the room *and* to watchers; `mic:set` without joining fails with `not_in_room`; disconnecting with the mic on broadcasts `presence:mic` with `mic: false`. Follow the `describe('camera slots')` block. |
| `tests/integration/api-video-token-route.test.ts` | `canPublishSources: ['camera', 'microphone']`. |

### Playwright

**Never run Playwright from the real repo folder.** `playwright.config.ts` loads `.env`, which points at production, and the tests insert users. Always run it from the throwaway copy in Appendix A.

Two setup changes:
- `playwright.config.ts`: add `'--autoplay-policy=no-user-gesture-required'` to `launchOptions.args`. Chrome's fake media device (already configured) supplies a test tone as the microphone.
- `e2e/users.ts`: in `signedInUser`, change `permissions: ['camera']` to `permissions: ['camera', 'microphone']`.

**New file `e2e/dashboard-mobile.spec.ts` (WS1 and WS2):**
```ts
import { expect, test, type Page } from '@playwright/test';
import { removeUsers, signedInUser, type TestUser } from './users';

let user: TestUser;

test.beforeAll(async ({ browser, baseURL }) => {
  user = await signedInUser(browser, baseURL!, 'Phone Person');
  // a saved lecture, so the dashboard shows a real player
  await user.page.goto('/dashboard');
  await user.page.evaluate(() =>
    localStorage.setItem(
      'swm:dashboard-lecture',
      JSON.stringify({
        id: 'e2e',
        embedUrl: 'https://www.youtube.com/embed/aqz-KE-bpKQ?rel=0&modestbranding=1',
        url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        label: 'E2E lecture',
      }),
    ),
  );
});

test.afterAll(async () => {
  await user.context.close();
  await removeUsers([user]);
});

async function box(page: Page, selector: string) {
  return page
    .locator(selector)
    .filter({ visible: true })
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, width: r.width, height: r.height };
    });
}

for (const size of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
]) {
  test(`the lecture player is 16:9 at ${size.width}x${size.height}`, async () => {
    await user.page.setViewportSize(size);
    await user.page.goto('/dashboard');
    const player = await box(user.page, 'iframe[title="YouTube player"]');
    expect(player.width / player.height).toBeCloseTo(16 / 9, 1);
  });
}

test('on a phone the todo strip starts below the first screen and the dock stays put', async () => {
  const { page } = user;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  const dock = await box(page, 'button[aria-label="Leaderboard"]');
  const todo = await box(page, '[data-testid="dashboard-todo"]');
  expect(todo.top).toBeGreaterThanOrEqual(dock.top);

  await page.locator('[data-testid="dashboard-todo"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-testid="dashboard-todo"]')).toBeInViewport();
  expect((await box(page, 'button[aria-label="Leaderboard"]')).top).toBeCloseTo(dock.top, 0);
});

test('the phone drawer is solid, covers the top bar and opens fast', async () => {
  const { page } = user;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');

  // milliseconds from the click until the drawer stops moving
  const settledMs = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const aside = document.getElementById('dashboard-sidebar')!;
        const start = performance.now();
        let last = '';
        let changedAt = start;
        document.querySelector<HTMLButtonElement>('button[aria-label="Open navigation menu"]')!.click();
        const tick = (now: number) => {
          const value = getComputedStyle(aside).transform;
          if (value !== last) {
            last = value;
            changedAt = now;
          }
          if (now - changedAt > 300) resolve(changedAt - start);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  expect(settledMs).toBeLessThan(260);

  const background = await page
    .locator('#dashboard-sidebar')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background.includes('/') || background.startsWith('rgba')).toBe(false); // no transparency

  const topmost = await page.evaluate(() => {
    const nav = document.getElementById('dashboard-top-nav-controls')!.getBoundingClientRect();
    return document
      .elementFromPoint(nav.left + nav.width / 2, nav.top + nav.height / 2)
      ?.getAttribute('aria-label');
  });
  expect(topmost).toBe('Close navigation');
});
```
If the browser reports the colour in another format, adjust only the transparency check: the point is that the alpha is 1. Note that `getComputedStyle` may return `oklch(...)`, and a value with `/ ` in it has an alpha.

**`e2e/rooms.spec.ts` (WS4).** Add three tests right after "you see a camera even with your own camera off":
```ts
async function expectPlayingAudio(page: Page, userId: string) {
  const audio = page.locator(`audio[data-room-audio="${userId}"]`);
  await expect(audio).toHaveCount(1, { timeout: 20_000 });
  await expect
    .poll(
      () =>
        audio.evaluate((el: HTMLAudioElement) => {
          const track = (el.srcObject as MediaStream | null)?.getAudioTracks()[0];
          return Boolean(track && track.readyState === 'live' && !el.paused);
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
}
```
1. **"you hear someone with your own microphone off".** The host clicks "Turn microphone on" in their own tile. The friend's tile for the host gets `data-mic="on"`, and `expectPlayingAudio(friend.page, host.id)` passes. Then check the button order in the host's own tile: the button whose aria-label contains "microphone" comes directly after the one containing "camera".
2. **"the microphone stays on across pages until you turn it off".** The host goes to `/dashboard`; the pill shows the "Microphone on" icon and the friend still hears audio. The host opens the pill menu and clicks "Turn microphone off". The friend's tile for the host gets `data-mic="off"`, and the friend's page has no `audio[data-room-audio="<host id>"]`.
3. **"a refresh brings you back with your microphone off".** The host turns the mic on in the room and reloads. The host's tile shows "Turn microphone on", and the friend sees `data-mic="off"`.

The existing "nothing threw along the way" test then also covers the new code.

---

## 8. Execution order

1. WS1 dashboard layout → CP1
2. WS2 sidebar → CP2
3. WS3 motion pass → CP3
4. WS4 microphone → CP4

Tests are written with each workstream, not at the end. At every checkpoint, `npm run check` and `npm test` pass, and the Playwright suite passes against the local setup.

## 9. Deploy

- No database migration and no new environment variables. The LiveKit project needs no changes.
- The socket server (Render) and the web app (Vercel) both deploy from the same merge to `main`, and both must ship together. The protocol change is additive, so open tabs keep working during the rollout.
- Commit style, if you're asked to commit: lowercase `type: summary`, optionally `| short detail`, then terse `- area: change` bullets (look at `git log main` first). No AI attribution or "generated by" lines in commits or PR descriptions.

## 10. Not in this phase

- Per-user timezones, friends, notifications, a marketing landing page (still Phase 3+ candidates).
- Push-to-talk, an active-speaker highlight, choosing input/output devices, noise-gate settings.
- Escape-to-close for the phone drawer, and swipe gestures.
- Removing the frame around the dashboard player on phones (it stays, so the video is about 85% of the screen width).
- Making the joke "Reduced motion" toggle in Settings real (the OS setting is respected via 5.4).
- The desktop (≥1280 px) player is also not 16:9 (it fills its row, 515×474 at 1280×800, letterboxed). Unchanged here, because the desktop layout stays as it is.

---

## Appendix A: Running everything locally without touching production

The app talks to Postgres through Neon's serverless driver, which can't reach a plain local Postgres. So the tests run from a **throwaway copy** of your working tree where that one import is swapped for the standard Postgres driver (`@prisma/adapter-pg`, already installed). Don't make that swap in the real repo.

```bash
# 1. throwaway database and redis
docker run -d --name curtus-dev-pg -e POSTGRES_PASSWORD=local -e POSTGRES_DB=curtus -p 127.0.0.1:55433:5432 postgres:17-alpine
docker run -d --name curtus-dev-redis -p 127.0.0.1:56379:6379 redis:7-alpine

# 2. a copy of the working tree (node_modules are hard-linked, not copied)
COPY=/tmp/curtus-local
mkdir -p $COPY
rsync -a --exclude node_modules --exclude .next --exclude .git --exclude .env ./ $COPY/
cp -al node_modules $COPY/node_modules
cp -al server/node_modules $COPY/server/node_modules
sed -i "s#{ PrismaNeon }#{ PrismaPg as PrismaNeon }#; s#adapter-neon#adapter-pg#" $COPY/lib/db.ts $COPY/server/src/db.ts
```
- `cp -al` hard-links, which only works when `/tmp` is on the same disk as the repo. If it fails, use `cp -a` instead.
- Because of the hard links, never run `npm install` (or anything else that writes into `node_modules`) inside the copy: it would change the real repo's `node_modules` too.

3. Create `$COPY/.env` with exactly this:
```
DATABASE_URL=postgresql://postgres:local@127.0.0.1:55433/curtus
PRISMA_DATABASE_URL=postgresql://postgres:local@127.0.0.1:55433/curtus
UPSTASH_REDIS_URL=http://127.0.0.1:58079
UPSTASH_REDIS_TOKEN=local
UPSTASH_REDIS_REST_URL=http://127.0.0.1:58079
UPSTASH_REDIS_REST_TOKEN=local
BETTER_AUTH_SECRET=local-only-secret-for-tests-0001
BETTER_AUTH_URL=http://localhost:3100
BETTER_AUTH_URL_LOCAL=http://localhost:3100
NEXT_PUBLIC_APP_URL=http://localhost:3100
NEXT_PUBLIC_APP_URL_LOCAL=http://localhost:3100
NEXT_PUBLIC_SOCKET_URL=http://localhost:4101
NEXT_PUBLIC_SOCKET_URL_LOCAL=http://localhost:4101
GOOGLE_CLIENT_ID=x
GOOGLE_CLIENT_SECRET=x
GITHUB_CLIENT_ID=x
GITHUB_CLIENT_SECRET=x
```
For the video and microphone tests, append the three LiveKit lines **without printing them**:
```bash
grep '^LIVEKIT_' .env >> $COPY/.env
```

4. Schema, Redis REST stand-in, servers (one terminal each):
```bash
cd $COPY && npx prisma migrate deploy
node $COPY/upstash-shim.cjs                       # save Appendix B there first
cd $COPY/server && PORT=4101 DOTENV_CONFIG_PATH=../.env npx tsx src/index.ts
cd $COPY && npx next build && npx next start -p 3100
```

5. Tests:
```bash
cd $COPY && E2E_BASE_URL=http://localhost:3100 E2E_BROWSER_CHANNEL=chrome npx playwright test
```

After a code change, rsync the working tree again (step 2's `rsync` line, then re-run the `sed`), rebuild, and restart `next start`.

6. Clean up. The copy holds the LiveKit keys.
```bash
docker rm -f -v curtus-dev-pg curtus-dev-redis
rm -rf /tmp/curtus-local
```

## Appendix B: Upstash REST stand-in (`upstash-shim.cjs`)

The app and socket server use Upstash's REST API. This file translates that API to the local Redis on port 56379. It lives only in the throwaway copy, not in the repo.

```js
// local stand-in for the Upstash REST API, backed by a plain redis
const http = require('http');
const net = require('net');
const sock = net.connect(56379, '127.0.0.1');
const waiting = [];
let buf = Buffer.alloc(0);

function parse(pos) {
  const end = buf.indexOf('\r\n', pos);
  if (end < 0) return null;
  const type = String.fromCharCode(buf[pos]);
  const line = buf.toString('utf8', pos + 1, end);
  let next = end + 2;
  if (type === '+') return [{ ok: line }, next];
  if (type === '-') return [{ err: line }, next];
  if (type === ':') return [Number(line), next];
  const n = Number(line);
  if (n < 0) return [null, next];
  if (type === '$') {
    if (buf.length < next + n + 2) return null;
    return [{ bulk: Buffer.from(buf.subarray(next, next + n)) }, next + n + 2];
  }
  const items = [];
  for (let i = 0; i < n; i++) {
    const r = parse(next);
    if (!r) return null;
    items.push(r[0]);
    next = r[1];
  }
  return [items, next];
}

sock.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  for (let r = parse(0); r; r = parse(0)) {
    buf = buf.subarray(r[1]);
    waiting.shift()(r[0]);
  }
});

function run(args) {
  const parts = [Buffer.from(`*${args.length}\r\n`)];
  for (const a of args) {
    const b = Buffer.from(typeof a === 'string' ? a : JSON.stringify(a));
    parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n'));
  }
  return new Promise((resolve) => {
    waiting.push(resolve);
    sock.write(Buffer.concat(parts));
  });
}

function format(v, b64) {
  if (v === null || typeof v === 'number') return v;
  if (Array.isArray(v)) return v.map((x) => format(x, b64));
  if (v.ok !== undefined) {
    return v.ok === 'OK' || !b64 ? v.ok : Buffer.from(v.ok).toString('base64');
  }
  if (v.bulk) return v.bulk.toString(b64 ? 'base64' : 'utf8');
  return v.err;
}

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      const b64 = req.headers['upstash-encoding'] === 'base64';
      const wrap = (v) =>
        v && v.err !== undefined ? { error: v.err } : { result: format(v, b64) };
      const json = JSON.parse(body || '[]');
      const many = req.url.startsWith('/pipeline') || req.url.startsWith('/multi-exec');
      const out = many ? (await Promise.all(json.map(run))).map(wrap) : wrap(await run(json));
      res.writeHead(!many && out.error ? 400 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  })
  .listen(58079, '127.0.0.1', () => console.log('shim ready'));
```
