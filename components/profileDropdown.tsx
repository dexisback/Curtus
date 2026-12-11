'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { m, AnimatePresence } from 'motion/react';
import { EXIT, QUICK } from '@/lib/ui-motion';
import {
  UserCircle,
  SlidersHorizontal,
  HelpCircle,
  LogIn,
  LogOut,
} from 'lucide-react';
import { signOut } from '@/lib/auth-client';
import { useAccountGate } from '@/components/account-gate';
import { useSound } from '@/components/sound-provider';
import { useActiveRoom } from '@/components/room/active-room-provider';
import { disconnectSocket } from '@/lib/socket';
import AvatarWithFallback from '@/components/ui/avatar-with-fallback';
import { clearDashboardLecture } from '@/lib/dashboard-lecture';

type UserLite = {
  name?: string | null;
  image?: string | null;
  email?: string | null;
};

export default function ProfileDropdown({ user }: { user: UserLite }) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { play } = useSound();
  const { exit: exitRoom } = useActiveRoom();
  const { isGuest, needsAccount } = useAccountGate();

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  async function handleSignOut() {
    play('modalClose');
    clearDashboardLecture();
    exitRoom();
    disconnectSocket();
    await signOut({
      fetchOptions: {
        onSuccess: () => router.replace('/login'),
      },
    });
  }

  const avatarUrl = user?.image;
  const displayName = user?.name ?? user?.email ?? 'User';

  const menuItems = [
    {
      label: 'Profile',
      icon: UserCircle,
      onClick: () => {
        router.push('/profile');
      },
    },
    {
      label: 'Preferences',
      icon: SlidersHorizontal,
      onClick: () => {
        router.push('/settings');
      },
    },
    {
      label: 'Help',
      icon: HelpCircle,
      onClick: () => {
        window.location.assign('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      },
    },
    // signing a guest out would strand their progress
    isGuest
      ? {
          label: 'Sign in',
          icon: LogIn,
          onClick: () => needsAccount('account'),
        }
      : { label: 'Sign Out', icon: LogOut, onClick: handleSignOut },
  ];

  return (
    <div ref={ref} className="relative z-50">
      <m.button
        onClick={() => {
          const next = !isOpen;
          play(next ? 'modalOpen' : 'modalClose');
          setIsOpen(next);
        }}
        whileTap={{ scale: 0.95 }}
        aria-label="Account menu"
        aria-expanded={isOpen}
        className="h-10 w-10 rounded-full bg-secondary flex items-center justify-center
          hover:bg-accent transition-colors duration-150 cursor-pointer
          border border-border/40 shadow-[0_1px_2px_rgba(17,24,39,0.04)] overflow-hidden"
      >
        <AvatarWithFallback
          name={displayName}
          src={avatarUrl}
          className="h-full w-full rounded-full"
          fallbackClassName="rounded-full bg-muted text-[10px] font-semibold text-foreground"
        />
      </m.button>

      <AnimatePresence>
        {isOpen && (
          <m.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none', transition: EXIT }}
            transition={QUICK}
            className="absolute right-0 mt-1.5 w-[168px] origin-top-right rounded-xl bg-popover border border-border/60
              shadow-[0_1px_2px_rgba(17,24,39,0.05),0_4px_12px_rgba(17,24,39,0.06),0_12px_28px_rgba(17,24,39,0.05)]
              p-1"
          >
            {menuItems.map((item) => (
              <m.button
                key={item.label}
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  play('tap');
                  setIsOpen(false);
                  void item.onClick();
                }}
                className="w-full flex min-h-[40px] items-center gap-2.5 text-left px-2.5 py-[6px] text-xs rounded-lg
                  text-foreground/80 hover:text-foreground hover:bg-accent/70
                  active:bg-accent transition-colors duration-150 cursor-pointer"
              >
                <item.icon size={13} strokeWidth={1.5} className="opacity-45" />
                {item.label}
              </m.button>
            ))}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// — Header dropdown: avatar menu (session from server layout); sign-out routes to /login.
