/** Motion rules: docs/phase-2-mobile-and-motion.md, section 5. */

/** Enters and exits: starts fast, so the response feels instant. Never ease-in. */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** Something already on screen moving or changing size. */
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

/** iOS-like drawer curve. */
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/** Modals and panels. */
export const ENTER = { duration: 0.2, ease: EASE_OUT };
/** Leaving is always faster than arriving. */
export const EXIT = { duration: 0.12, ease: EASE_OUT };
/** Dropdowns, toggles, inline messages. */
export const QUICK = { duration: 0.15, ease: EASE_OUT };
/** Press feedback, and the default for anything without its own transition. */
export const PRESS = { duration: 0.16, ease: EASE_OUT };
/** Layout moving on screen: the sidebar rail, room tiles reflowing. */
export const MOVE = { duration: 0.22, ease: EASE_IN_OUT };
