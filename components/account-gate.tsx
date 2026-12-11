'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import { X } from 'lucide-react';
import GoogleIcon from '@/components/google-icon';
import { useSound } from '@/components/sound-provider';
import { startGoogleSignIn } from '@/lib/google-sign-in';
import { ENTER, EXIT, QUICK } from '@/lib/ui-motion';

type AccountReason = 'rooms' | 'friends' | 'account';

const COPY: Record<AccountReason, { title: string; lead: string }> = {
  rooms: {
    title: 'Sign in to use rooms',
    lead: 'Rooms are for signed-in members.',
  },
  friends: {
    title: 'Sign in to add friends',
    lead: 'Friends are for signed-in members.',
  },
  account: {
    title: 'Save your progress',
    lead: 'Sign in with Google to keep it.',
  },
};

type AccountGate = {
  isGuest: boolean;
  /** For guests: opens the sign-in modal and returns true, so the caller stops. */
  needsAccount: (reason: AccountReason) => boolean;
};

const AccountGateContext = createContext<AccountGate>({
  isGuest: false,
  needsAccount: () => false,
});

export function useAccountGate() {
  return useContext(AccountGateContext);
}

export function AccountGateProvider({
  isGuest,
  children,
}: {
  isGuest: boolean;
  children: React.ReactNode;
}) {
  const { play } = useSound();
  const [reason, setReason] = useState<AccountReason | null>(null);

  const needsAccount = useCallback(
    (next: AccountReason) => {
      if (!isGuest) return false;
      play('modalOpen');
      setReason(next);
      return true;
    },
    [isGuest, play],
  );

  const value = useMemo(
    () => ({ isGuest, needsAccount }),
    [isGuest, needsAccount],
  );

  return (
    <AccountGateContext.Provider value={value}>
      {children}
      {reason && (
        <SignInModal reason={reason} onExited={() => setReason(null)} />
      )}
    </AccountGateContext.Provider>
  );
}

function SignInModal({
  reason,
  onExited,
}: {
  reason: AccountReason;
  onExited: () => void;
}) {
  const { play } = useSound();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const leadId = useId();
  const copy = COPY[reason];

  const close = useCallback(() => {
    play('modalClose');
    setOpen(false);
  }, [play]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    const focus = setTimeout(() => googleRef.current?.focus(), 80);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
      clearTimeout(focus);
    };
  }, [open, close]);

  async function continueWithGoogle() {
    setBusy(true);
    setError(null);
    const next = `${window.location.pathname}${window.location.search}`;
    const failure = await startGoogleSignIn(next);
    if (failure) {
      play('error');
      setError(failure);
      setBusy(false);
    }
  }

  return createPortal(
    <AnimatePresence onExitComplete={onExited}>
      {open && (
        <m.div
          key="sign-in-overlay"
          className="fixed inset-0 z-[210] flex max-h-[100dvh] items-end justify-center overflow-y-auto overflow-x-hidden p-4 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
          transition={QUICK}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            className="absolute inset-0 bg-background/25"
            style={{
              backdropFilter: 'blur(8px) saturate(1.1)',
              WebkitBackdropFilter: 'blur(8px) saturate(1.1)',
            }}
          />

          <m.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={leadId}
            className="relative z-10 my-auto w-full max-w-sm sm:my-0"
            initial={{ opacity: 0, y: 8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.985, transition: EXIT }}
            transition={ENTER}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="shadow-float rounded-2xl border border-border/40 bg-card/97 p-5 ring-1 ring-inset ring-black/[0.035] dark:border-border/50 dark:bg-card/95 dark:ring-white/[0.06]
                dark:shadow-[0_2px_4px_rgb(0_0_0/0.28),0_22px_52px_rgb(0_0_0/0.32),inset_0_1px_0_rgb(255_255_255/0.05)]"
            >
              <div className="mb-1 flex items-center justify-between">
                <h2
                  id={titleId}
                  className="text-sm font-semibold text-foreground"
                >
                  {copy.title}
                </h2>
                <m.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  aria-label="Close"
                  onClick={close}
                  className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground
                    hover:bg-muted/60 hover:text-foreground transition-colors duration-150"
                >
                  <X size={14} strokeWidth={1.75} />
                </m.button>
              </div>

              <p
                id={leadId}
                className="mb-4 text-[12px] leading-relaxed text-muted-foreground"
              >
                {copy.lead} Your study time, todos and library come with you.
              </p>

              {error && (
                <p
                  role="alert"
                  className="mb-3 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
                >
                  {error}
                </p>
              )}

              <m.button
                ref={googleRef}
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={busy}
                onClick={() => void continueWithGoogle()}
                className="flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border border-border/70 bg-background px-4 text-[12px]
                  font-medium text-foreground transition-colors duration-150 hover:bg-accent/60 disabled:opacity-60"
              >
                <GoogleIcon size={15} />
                {busy ? 'Redirecting…' : 'Continue with Google'}
              </m.button>

              <m.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={close}
                className="mt-2 flex min-h-[40px] w-full items-center justify-center text-[11.5px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
              >
                Not now
              </m.button>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
