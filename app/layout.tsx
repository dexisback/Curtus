import type { Metadata, Viewport } from 'next';
import {
  Funnel_Display,
  Funnel_Sans,
  Geist,
  Geist_Mono,
} from 'next/font/google';

import SocketPrewarm from '@/components/socket-prewarm';
import { getCachedUserSettings } from '@/lib/rsc-cache';
import { getServerSession } from '@/lib/session';
import Providers from './providers';

import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

// dark theme only, so not preloaded
const funnelSans = Funnel_Sans({
  variable: '--font-funnel-sans',
  subsets: ['latin'],
  preload: false,
});

const funnelDisplay = Funnel_Display({
  variable: '--font-funnel-display',
  subsets: ['latin'],
  preload: false,
});

export const metadata: Metadata = {
  title: 'Curtus',
  description: 'Study rooms, shared focus, and accountability.',
};

// cover: the page reaches the screen edges, so env(safe-area-inset-*) has values
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let session: Awaited<ReturnType<typeof getServerSession>> = null;
  try {
    session = await getServerSession();
  } catch (err) {
    console.warn(
      '[layout] getServerSession failed; continuing unauthenticated',
      err,
    );
  }

  let initialUserSettings = null;
  if (session) {
    try {
      initialUserSettings = await getCachedUserSettings(session.user.id);
    } catch (err) {
      console.warn(
        '[layout] getCachedUserSettings failed; continuing with defaults',
        err,
      );
      initialUserSettings = null;
    }
  }

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${funnelSans.variable} ${funnelDisplay.variable} antialiased`}
        suppressHydrationWarning
      >
        <Providers
          initialUserSettings={initialUserSettings}
          isGuest={Boolean(session?.user.isAnonymous)}
        >
          <SocketPrewarm />
          {children}
        </Providers>
      </body>
    </html>
  );
}

// — Root layout: fonts, one Prisma settings read when session exists, providers, metadata.
