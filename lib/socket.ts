import { io, type Socket } from 'socket.io-client';

import {
  CLIENT_OUTDATED,
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@/shared/realtime-protocol';

export type StudySocket = Socket<ServerToClientEvents, ClientToServerEvents>;

type Payload<E extends keyof ClientToServerEvents> = Parameters<
  ClientToServerEvents[E]
>[0];
type Ack<E extends keyof ClientToServerEvents> = Parameters<
  Parameters<ClientToServerEvents[E]>[1]
>[0];

let socketSingleton: StudySocket | null = null;
let socketTokenCache: {
  token: string;
  requestId: string;
  expiresAtMs: number;
} | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retries = 0;

function getCookieAuth() {
  return {
    cookie: typeof document === 'undefined' ? '' : document.cookie,
  };
}

async function getSocketToken() {
  const now = Date.now();
  if (socketTokenCache && socketTokenCache.expiresAtMs > now) {
    return socketTokenCache;
  }
  try {
    const res = await fetch('/api/socket/token', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const requestId = res.headers.get('x-request-id') ?? crypto.randomUUID();
    const data = (await res.json()) as { token?: string };
    if (!data.token) return null;
    socketTokenCache = {
      token: data.token,
      requestId,
      expiresAtMs: now + 8 * 60 * 1000,
    };
    return socketTokenCache;
  } catch {
    return null;
  }
}

/** The server speaks a newer protocol than this tab: load the new app, once. */
function reloadForNewVersion() {
  const key = 'curtus:reloaded-at';
  if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 60_000) return;
  sessionStorage.setItem(key, String(Date.now()));
  window.location.reload();
}

/** Socket.IO doesn't retry on its own after the server refuses a connection. */
function retryLater(socket: StudySocket) {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(
    () => socket.connect(),
    Math.min(30_000, 1_000 * 2 ** retries++),
  );
}

export function getSocket(): StudySocket | null {
  if (typeof window === 'undefined') return null;
  const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (!socketUrl) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        'NEXT_PUBLIC_SOCKET_URL is not set. Realtime features are disabled.',
      );
    }
    return null;
  }

  if (!socketSingleton) {
    const socket: StudySocket = io(socketUrl, {
      autoConnect: false,
      withCredentials: true,
      auth: async (cb) => {
        const tokenMeta = await getSocketToken();
        cb({
          v: PROTOCOL_VERSION,
          ...getCookieAuth(),
          ...(tokenMeta
            ? {
                socketToken: tokenMeta.token,
                requestId: tokenMeta.requestId,
              }
            : {}),
        });
      },
    });

    socket.on('connect', () => {
      retries = 0;
    });
    socket.on('connect_error', (error) => {
      if (error.message === CLIENT_OUTDATED) {
        reloadForNewVersion();
        return;
      }
      console.warn('[socket] connection refused:', error.message);
      if (!socket.active) {
        socketTokenCache = null;
        retryLater(socket);
      }
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') retryLater(socket);
    });
    socketSingleton = socket;
  }

  return socketSingleton;
}

export function connectWithAuth() {
  const socket = getSocket();
  if (!socket) return null;
  if (!socket.active) socket.connect();
  return socket;
}

export function disconnectSocket() {
  clearTimeout(retryTimer);
  socketTokenCache = null;
  socketSingleton?.disconnect();
}

/** Emits and waits for the server's answer. Never rejects. */
export function emitWithAck<E extends keyof ClientToServerEvents>(
  socket: StudySocket,
  event: E,
  payload: Payload<E>,
  timeoutMs = 8_000,
): Promise<Ack<E> | { ok: false; error: 'timeout' }> {
  return new Promise((resolve) => {
    const timed = socket.timeout(timeoutMs) as unknown as {
      emit: (
        event: string,
        payload: unknown,
        ack: (error: Error | null, reply?: Ack<E>) => void,
      ) => void;
    };
    timed.emit(event, payload, (error, reply) => {
      resolve(error || !reply ? { ok: false, error: 'timeout' } : reply);
    });
  });
}

// — socket.ts: Browser Socket.IO client singleton, auth, reconnects and acked emits.
