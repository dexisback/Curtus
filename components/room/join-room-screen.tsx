'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { m } from 'motion/react';
import { ENTER } from '@/lib/ui-motion';
import { Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAccountGate } from '@/components/account-gate';

/** What an invite link shows to someone who isn't a member yet. */
export default function JoinRoomScreen({
  code,
  name,
  hostName,
  memberCount,
}: {
  code: string;
  name: string;
  hostName: string | null;
  memberCount: number;
}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const { needsAccount } = useAccountGate();

  async function join() {
    if (needsAccount('rooms')) return;
    setJoining(true);
    const res = await fetch('/api/rooms/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }).catch(() => null);
    if (!res?.ok) {
      setJoining(false);
      toast.error("Couldn't join the room. Try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex min-h-dvh w-full items-center justify-center p-4">
      <m.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={ENTER}
        className="shadow-float w-full max-w-sm rounded-2xl border border-border/50 bg-card p-6 text-center"
      >
        <h1 className="text-balance text-[17px] font-semibold tracking-tight text-foreground">
          Join {name}?
        </h1>
        <p className="mt-1.5 flex items-center justify-center gap-1.5 text-[12px] text-muted-foreground">
          <Users size={13} strokeWidth={1.6} />
          {memberCount === 1 ? '1 member' : `${memberCount} members`}
          {hostName ? ` · hosted by ${hostName}` : ''}
        </p>
        <button
          type="button"
          onClick={() => void join()}
          disabled={joining}
          className="app-cta-surface mt-5 flex min-h-[40px] w-full items-center justify-center rounded-lg text-[12.5px] font-medium text-cta-foreground disabled:opacity-60"
        >
          {joining ? 'Joining…' : 'Join room'}
        </button>
        <Link
          href="/rooms"
          className="mt-3 inline-block text-[11.5px] text-muted-foreground hover:text-foreground"
        >
          Not now
        </Link>
      </m.div>
    </div>
  );
}
