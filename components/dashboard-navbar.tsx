'use client';

import { Menu, Play, Square } from 'lucide-react';
import { useServerUserSettings } from '@/components/server-user-settings';
import { m } from 'motion/react';
import { useMobileNav } from '@/components/mobile-nav-context';
import { useSound } from '@/components/sound-provider';
import { useStudyTimer } from '@/components/study-timer-provider';
import ActiveRoomPill from '@/components/room/active-room-pill';
import SoundToggle from '@/components/sound-toggle';
import ThemeToggle from '@/components/theme-toggle';
import ProfileDropdown from '@/components/profileDropdown';

type UserLite = {
  name?: string | null;
  image?: string | null;
  email?: string | null;
};

export default function DashboardNavbar({ user }: { user: UserLite }) {
  const { openMobileNav, toggleMobileNav, mobileNavOpen } = useMobileNav();
  const { active, redisAvailable, busy, toggle } = useStudyTimer();
  const settings = useServerUserSettings();

  const ddayText = (() => {
    const date = settings?.todoDdayDate;
    if (!date) return null;
    const target = new Date(`${date}T12:00:00`);
    if (Number.isNaN(target.getTime())) return null;
    const now = new Date();
    const today = new Date(now);
    today.setHours(12, 0, 0, 0);
    const diffDays = Math.round(
      (target.getTime() - today.getTime()) / 86_400_000,
    );
    const formatted =
      diffDays >= 0 ? `D-${diffDays}` : `D+${Math.abs(diffDays)}`;
    return formatted;
  })();
  const { play } = useSound();

  return (
    <header className="relative z-[138] flex w-full shrink-0 items-center justify-between gap-2 px-3 pb-0 pt-1 sm:px-4 sm:pt-2 lg:z-50 lg:justify-end lg:gap-0">
      <m.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={() => (mobileNavOpen ? toggleMobileNav() : openMobileNav())}
        className="-ml-0.5 flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border/50 bg-card/92 text-foreground/80 shadow-float backdrop-blur-md transition-colors hover:bg-muted/55 lg:hidden"
        aria-expanded={mobileNavOpen}
        aria-controls="dashboard-sidebar"
        aria-label={
          mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'
        }
      >
        <Menu size={18} strokeWidth={1.7} />
      </m.button>

      <m.nav
        initial={false}
        id="dashboard-top-nav-controls"
        className="shadow-float relative z-[138] ml-auto flex w-fit max-w-full min-w-0 items-center gap-0.5 rounded-2xl border border-border/50 bg-card/92 py-1 pl-1 pr-1 backdrop-blur-md
          lg:ml-0"
      >
        <ActiveRoomPill />

        {ddayText ? (
          <div
            className="hidden sm:flex items-center justify-center px-2.5 h-10 rounded-xl bg-transparent text-[11px] font-semibold tabular-nums text-muted-foreground"
            title="Days to your D-Day"
            aria-label={`D-Day countdown: ${ddayText}`}
          >
            {ddayText}
          </div>
        ) : null}

        <m.button
          type="button"
          whileTap={{ scale: 0.96 }}
          disabled={!redisAvailable || busy}
          aria-label={active ? 'Stop study timer' : 'Start study timer'}
          aria-pressed={active}
          title={
            !redisAvailable
              ? 'Study timer unavailable (Redis)'
              : active
                ? 'Stop study timer'
                : 'Start study timer'
          }
          onClick={() => {
            play('tap');
            void toggle();
          }}
          className="flex h-10 min-h-[40px] w-10 min-w-[40px] items-center justify-center rounded-xl border-0 bg-transparent text-foreground/80 shadow-none [box-shadow:none] transition-colors hover:bg-muted/50 disabled:opacity-45"
        >
          {active ? (
            <Square size={16} strokeWidth={2} fill="currentColor" />
          ) : (
            <Play size={16} strokeWidth={1.8} className="translate-x-[0.5px]" />
          )}
        </m.button>
        <SoundToggle className="border-0 bg-transparent shadow-none [box-shadow:none] hover:bg-muted/50 max-[359px]:hidden" />
        <div className="h-4 w-px bg-border/60" aria-hidden />
        <ThemeToggle className="border-0 bg-transparent shadow-none [box-shadow:none] hover:bg-muted/50" />
        <div className="h-4 w-px bg-border/60" aria-hidden />
        <div className="pl-0.5 pr-0.5">
          <ProfileDropdown user={user} />
        </div>
      </m.nav>
    </header>
  );
}

// — Top bar for dashboard: title slot, theme, sound, profile menu.
