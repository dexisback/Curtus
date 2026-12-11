'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { connectWithAuth, emitWithAck, getSocket } from '@/lib/socket';
import {
  IDLE_SESSION,
  roomSessionReducer,
  type ActiveRoom,
  type RoomSession,
  type SessionAction,
} from '@/lib/room-session';
import RoomAudio from './room-audio';
import { useRoomMedia } from './use-room-media';

const STORAGE_KEY = 'curtus:active-room';
const REJOIN_DELAY_MS = 3_000;

type StoredRoom = ActiveRoom & { camera: boolean };
type StartMedia = { camera?: boolean; mic?: boolean };

function readStored(): StoredRoom | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredRoom) : null;
  } catch {
    return null;
  }
}

function writeStored(value: StoredRoom | null) {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // private mode: the room just won't survive a refresh
  }
}

function notConnected() {
  toast('Not connected to the room yet. Try again in a moment.', {
    id: 'room-not-live',
  });
}

type ActiveRoomContextValue = RoomSession & {
  /** Enters a room. Any other room you're in is exited. */
  enter: (room: ActiveRoom, start?: StartMedia) => void;
  /** Ends the session. You stay a member of the room. */
  exit: () => void;
  cameraOn: boolean;
  cameraStarting: boolean;
  cameraError: string | null;
  toggleCamera: () => void;
  micOn: boolean;
  micStarting: boolean;
  micError: string | null;
  toggleMic: () => void;
  media: ReturnType<typeof useRoomMedia>;
  /** The room page is on screen, so other people's video is worth loading. */
  setViewing: (viewing: boolean) => void;
};

const ActiveRoomContext = createContext<ActiveRoomContextValue | null>(null);

export function useActiveRoom() {
  const value = useContext(ActiveRoomContext);
  if (!value) throw new Error('useActiveRoom needs ActiveRoomProvider');
  return value;
}

/**
 * Owns the room you're in, across every page. Pages only display it, so
 * navigating around never exits the room or turns the camera or mic off.
 */
export default function ActiveRoomProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const [session, setSession] = useState<RoomSession>(IDLE_SESSION);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraPending, setCameraPending] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [micPending, setMicPending] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);

  // socket handlers need the current values the moment they change
  const sessionRef = useRef(session);
  const cameraRef = useRef(false);
  const restoreCameraRef = useRef(false);
  const micRef = useRef(false);
  const rejoinTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const joinRef = useRef<() => Promise<void>>(async () => {});

  const dispatch = useCallback((action: SessionAction) => {
    sessionRef.current = roomSessionReducer(sessionRef.current, action);
    setSession(sessionRef.current);
  }, []);

  const persist = useCallback(() => {
    const { room } = sessionRef.current;
    writeStored(
      room
        ? { ...room, camera: cameraRef.current || restoreCameraRef.current }
        : null,
    );
  }, []);

  const applyCamera = useCallback(
    (on: boolean) => {
      cameraRef.current = on;
      restoreCameraRef.current = false;
      setCameraOn(on);
      persist();
    },
    [persist],
  );

  const showCameraError = useCallback((message: string) => {
    setCameraError(message);
    toast.error(message, { id: 'camera-error' });
  }, []);

  // the mic is never stored, so a refresh always brings you back muted
  const applyMic = useCallback((on: boolean) => {
    micRef.current = on;
    setMicOn(on);
  }, []);

  const showMicError = useCallback((message: string) => {
    setMicError(message);
    toast.error(message, { id: 'mic-error' });
  }, []);

  /** Asks the server for one of the room's camera slots. */
  const claimCamera = useCallback(async () => {
    const socket = getSocket();
    const { room, cameraLimit } = sessionRef.current;
    if (!socket || !room) return;
    setCameraPending(true);
    const reply = await emitWithAck(socket, 'camera:set', {
      roomId: room.id,
      on: true,
    });
    setCameraPending(false);
    if (sessionRef.current.room?.id !== room.id) return;
    if (reply.ok) {
      applyCamera(true);
      return;
    }
    applyCamera(false);
    showCameraError(
      reply.error === 'camera_full'
        ? `Only ${cameraLimit} cameras can be on at once`
        : 'Could not turn your camera on. Try again.',
    );
  }, [applyCamera, showCameraError]);

  const releaseCamera = useCallback(() => {
    const { room } = sessionRef.current;
    applyCamera(false);
    if (room) {
      getSocket()?.emit('camera:set', { roomId: room.id, on: false }, () => {});
    }
  }, [applyCamera]);

  const claimMic = useCallback(async () => {
    const socket = getSocket();
    const { room } = sessionRef.current;
    if (!socket || !room) return;
    setMicPending(true);
    const reply = await emitWithAck(socket, 'mic:set', {
      roomId: room.id,
      on: true,
    });
    setMicPending(false);
    if (sessionRef.current.room?.id !== room.id) return;
    if (reply.ok) {
      applyMic(true);
      return;
    }
    applyMic(false);
    showMicError('Could not turn your microphone on. Try again.');
  }, [applyMic, showMicError]);

  const releaseMic = useCallback(() => {
    const { room } = sessionRef.current;
    applyMic(false);
    if (room) {
      getSocket()?.emit('mic:set', { roomId: room.id, on: false }, () => {});
    }
  }, [applyMic]);

  const join = useCallback(async () => {
    clearTimeout(rejoinTimerRef.current);
    const socket = connectWithAuth();
    const { room } = sessionRef.current;
    // when not connected yet, the 'connect' listener joins
    if (!socket?.connected || !room) return;

    const reply = await emitWithAck(socket, 'room:join', { roomId: room.id });
    const current = sessionRef.current;
    if (current.room?.id !== room.id || current.status === 'replaced') return;

    if (reply.ok) {
      dispatch({
        type: 'joined',
        selfId: reply.selfId,
        snapshot: reply.snapshot,
      });
      if (cameraRef.current || restoreCameraRef.current) void claimCamera();
      if (micRef.current) void claimMic(); // presence resets on every join
      return;
    }
    if (reply.error === 'not_member') {
      applyCamera(false);
      applyMic(false);
      dispatch({ type: 'end' });
      persist();
      toast.error('You are no longer a member of this room');
      router.push('/rooms');
      return;
    }
    rejoinTimerRef.current = setTimeout(
      () => void joinRef.current(),
      REJOIN_DELAY_MS,
    );
  }, [applyCamera, applyMic, claimCamera, claimMic, dispatch, persist, router]);

  useEffect(() => {
    joinRef.current = join;
  }, [join]);

  const end = useCallback(() => {
    clearTimeout(rejoinTimerRef.current);
    cameraRef.current = false;
    restoreCameraRef.current = false;
    setCameraOn(false);
    setCameraError(null);
    micRef.current = false;
    setMicOn(false);
    setMicError(null);
    dispatch({ type: 'end' });
    writeStored(null);
  }, [dispatch]);

  const enter = useCallback(
    (room: ActiveRoom, start: StartMedia = {}) => {
      const current = sessionRef.current;
      if (current.room?.id === room.id && current.status !== 'replaced') return;

      const stored = readStored();
      cameraRef.current = false;
      restoreCameraRef.current =
        start.camera || (stored?.id === room.id && stored.camera);
      setCameraOn(false);
      setCameraError(null);
      micRef.current = Boolean(start.mic); // claimed once joined
      setMicOn(false);
      setMicError(null);
      dispatch({ type: 'enter', room });
      persist();
      void join();
    },
    [dispatch, join, persist],
  );

  const exit = useCallback(() => {
    const { room } = sessionRef.current;
    if (!room) return;
    getSocket()?.emit('room:exit', { roomId: room.id }, () => {});
    end();
  }, [end]);

  const toggleCamera = useCallback(() => {
    if (sessionRef.current.status !== 'live') {
      notConnected();
      return;
    }
    setCameraError(null);
    if (cameraRef.current) {
      releaseCamera();
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices) {
      showCameraError('Video needs HTTPS');
      return;
    }
    void claimCamera();
  }, [claimCamera, releaseCamera, showCameraError]);

  const toggleMic = useCallback(() => {
    if (sessionRef.current.status !== 'live') {
      notConnected();
      return;
    }
    setMicError(null);
    if (micRef.current) {
      releaseMic();
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices) {
      showMicError('Microphone needs HTTPS');
      return;
    }
    void claimMic();
  }, [claimMic, releaseMic, showMicError]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const isActive = (roomId: string) => sessionRef.current.room?.id === roomId;
    const removedFromRoom = (message: string) => {
      end();
      toast.error(message);
      router.push('/rooms');
    };

    const handlers = {
      connect: () => {
        const { room, status } = sessionRef.current;
        if (room && status !== 'replaced') void joinRef.current();
      },
      disconnect: () => dispatch({ type: 'disconnected' }),
      'member:joined': (
        p: Omit<Extract<SessionAction, { type: 'member:joined' }>, 'type'>,
      ) => dispatch({ type: 'member:joined', ...p }),
      'member:left': (p: { roomId: string; userId: string }) => {
        if (isActive(p.roomId) && p.userId === sessionRef.current.selfId) {
          end(); // left from another tab
          return;
        }
        dispatch({ type: 'member:left', ...p });
      },
      'member:updated': (
        p: Omit<Extract<SessionAction, { type: 'member:updated' }>, 'type'>,
      ) => dispatch({ type: 'member:updated', ...p }),
      'presence:online': (p: {
        roomId: string;
        userId: string;
        online: boolean;
      }) => dispatch({ type: 'presence:online', ...p }),
      'presence:camera': (p: {
        roomId: string;
        userId: string;
        camera: boolean;
      }) => dispatch({ type: 'presence:camera', ...p }),
      'presence:mic': (p: { roomId: string; userId: string; mic: boolean }) =>
        dispatch({ type: 'presence:mic', ...p }),
      'member:timer': (
        p: Omit<Extract<SessionAction, { type: 'member:timer' }>, 'type'>,
      ) => dispatch({ type: 'member:timer', ...p }),
      'room:kicked': (p: { roomId: string }) => {
        if (isActive(p.roomId))
          removedFromRoom('You were removed from the room');
      },
      'room:deleted': (p: { roomId: string }) => {
        if (isActive(p.roomId)) removedFromRoom('This room was deleted');
      },
      'session:replaced': (p: { roomId: string }) => {
        if (!isActive(p.roomId)) return;
        cameraRef.current = false;
        restoreCameraRef.current = false;
        setCameraOn(false);
        micRef.current = false;
        setMicOn(false);
        dispatch({ type: 'replaced', roomId: p.roomId });
        writeStored(null); // refreshing this tab shouldn't steal it back
      },
    };

    const entries = Object.entries(handlers) as [never, never][];
    for (const [event, handler] of entries) socket.on(event, handler);
    return () => {
      for (const [event, handler] of entries) socket.off(event, handler);
    };
  }, [dispatch, end, router]);

  // a refresh brings you back into the room you were in
  useEffect(() => {
    const stored = readStored();
    if (stored && !sessionRef.current.room) {
      enter({ id: stored.id, code: stored.code, name: stored.name });
    }
  }, [enter]);

  const onCameraError = useCallback(
    (message: string) => {
      releaseCamera();
      showCameraError(message);
    },
    [releaseCamera, showCameraError],
  );

  const onMicError = useCallback(
    (message: string) => {
      releaseMic();
      showMicError(message);
    },
    [releaseMic, showMicError],
  );

  const othersOnCamera = session.members.some(
    (m) => m.camera && m.id !== session.selfId,
  );
  const othersOnMic = session.members.some(
    (m) => m.mic && m.id !== session.selfId,
  );
  // listening needs the connection on every page; video only on the room page
  const media = useRoomMedia({
    roomCode:
      session.status === 'live' || session.status === 'reconnecting'
        ? (session.room?.code ?? null)
        : null,
    wanted: cameraOn || micOn || othersOnMic || (viewing && othersOnCamera),
    publishCamera: cameraOn,
    publishMic: micOn,
    onCameraError,
    onMicError,
  });

  const cameraStarting =
    cameraPending ||
    (cameraOn &&
      !media.tracks[session.selfId ?? ''] &&
      media.status !== 'error');
  const micStarting =
    micPending || (micOn && !media.localMic && media.status !== 'error');

  // usually after a refresh: the browser won't play audio before a tap
  const audioBlocked =
    !media.canPlayAudio && Object.keys(media.audioTracks).length > 0;
  const { startAudio } = media;
  useEffect(() => {
    if (!audioBlocked) {
      toast.dismiss('room-audio');
      return;
    }
    toast('Your browser paused the room audio', {
      id: 'room-audio',
      duration: Infinity,
      action: { label: 'Play', onClick: startAudio },
    });
  }, [audioBlocked, startAudio]);

  const value = useMemo(
    () => ({
      ...session,
      enter,
      exit,
      cameraOn,
      cameraStarting,
      cameraError,
      toggleCamera,
      micOn,
      micStarting,
      micError,
      toggleMic,
      media,
      setViewing,
    }),
    [
      session,
      enter,
      exit,
      cameraOn,
      cameraStarting,
      cameraError,
      toggleCamera,
      micOn,
      micStarting,
      micError,
      toggleMic,
      media,
    ],
  );

  return (
    <ActiveRoomContext.Provider value={value}>
      {children}
      <RoomAudio tracks={media.audioTracks} />
    </ActiveRoomContext.Provider>
  );
}
