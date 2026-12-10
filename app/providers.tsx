'use client';

import { Toaster } from 'sonner';
import MotionProvider from '@/components/motion-provider';
import ActiveRoomProvider from '@/components/room/active-room-provider';
import { ServerUserSettingsProvider } from '@/components/server-user-settings';

import { SoundProvider } from '@/components/sound-provider';
import { StudyTimerProvider } from '@/components/study-timer-provider';
import { ThemeProvider, useTheme } from '@/components/theme-provider';
import { WhiteNoiseProvider } from '@/components/white-noise-provider';
import StudyTimerInactivityGuard from '@/components/timer/study-timer-inactivity-guard';
import type { SerializedUserSettings } from '@/lib/user-settings';

function AppToaster() {
  const { theme } = useTheme();
  return (
    <Toaster
      theme={theme}
      position="top-center"
      toastOptions={{
        className:
          '!rounded-xl !border-border/60 !bg-popover !text-popover-foreground !shadow-lg',
        descriptionClassName: '!text-muted-foreground',
      }}
    />
  );
}

export default function Providers({
  children,
  initialUserSettings,
}: {
  children: React.ReactNode;
  initialUserSettings: SerializedUserSettings | null;
}) {
  return (
    <MotionProvider>
      <ServerUserSettingsProvider value={initialUserSettings}>
        <ThemeProvider>
          <AppToaster />
          <SoundProvider>
            <ActiveRoomProvider>
              <StudyTimerProvider>
                <WhiteNoiseProvider>
                  {children}
                  <StudyTimerInactivityGuard />
                </WhiteNoiseProvider>
              </StudyTimerProvider>
            </ActiveRoomProvider>
          </SoundProvider>
        </ThemeProvider>
      </ServerUserSettingsProvider>
    </MotionProvider>
  );
}

// — Client providers; initialUserSettings from root layout avoids duplicate /api/settings GETs.
