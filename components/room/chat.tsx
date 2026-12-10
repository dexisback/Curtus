'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { emitWithAck, getSocket } from '@/lib/socket';
import type { ChatMessagePayload } from '@/shared/realtime-protocol';

export type ChatMessage = Omit<ChatMessagePayload, 'roomId'>;

type ChatItem = ChatMessage & {
  status: 'sending' | 'sent' | 'failed';
  error?: string;
};

type Props = {
  roomCode: string;
  roomId: string;
  messages: ChatMessage[];
  currentUserId: string;
  /** In the room and connected, so messages can be sent. */
  live: boolean;
};

const PAGE_SIZE = 50;
const MAX_ATTEMPTS = 3;
/** Within this distance of the end, new messages keep the list scrolled down. */
const STICK_TO_BOTTOM_PX = 80;

function sameMessage(a: ChatMessage, b: ChatMessage) {
  return (
    a.id === b.id || Boolean(a.clientNonce && a.clientNonce === b.clientNonce)
  );
}

function mergeMessages(current: ChatItem[], incoming: ChatMessage[]) {
  const next = [...current];
  for (const message of incoming) {
    const index = next.findIndex((item) => sameMessage(item, message));
    const item: ChatItem = { ...message, status: 'sent' };
    if (index === -1) next.push(item);
    else next[index] = item;
  }
  return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export default function Chat({
  roomCode,
  roomId,
  messages: initialMessages,
  currentUserId,
  live,
}: Props) {
  const [messages, setMessages] = useState<ChatItem[]>(() =>
    initialMessages.map((message) => ({ ...message, status: 'sent' })),
  );
  const [input, setInput] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(initialMessages.length >= PAGE_SIZE);
  const listRef = useRef<HTMLUListElement>(null);
  const stickRef = useRef(true);
  const prependHeightRef = useRef<number | null>(null);
  const pendingRef = useRef(
    new Map<string, { content: string; attempts: number; busy: boolean }>(),
  );
  const liveRef = useRef(live);
  const sendRef = useRef<(nonce: string) => Promise<void>>(async () => {});

  const setItemStatus = useCallback(
    (nonce: string, status: ChatItem['status'], error?: string) => {
      setMessages((prev) =>
        prev.map((message) =>
          message.clientNonce === nonce
            ? { ...message, status, error }
            : message,
        ),
      );
    },
    [],
  );

  const send = useCallback(
    async (nonce: string) => {
      const pending = pendingRef.current.get(nonce);
      const socket = getSocket();
      // while out of the room it stays queued, and goes out on rejoin
      if (!pending || pending.busy || !socket || !liveRef.current) return;

      pending.busy = true;
      pending.attempts += 1;
      setItemStatus(nonce, 'sending');
      const reply = await emitWithAck(socket, 'chat:send', {
        roomId,
        content: pending.content,
        clientNonce: nonce,
      });
      pending.busy = false;

      if (reply.ok) {
        pendingRef.current.delete(nonce);
        setMessages((prev) => mergeMessages(prev, [reply.message]));
        return;
      }
      if (reply.error !== 'rate_limited' && pending.attempts < MAX_ATTEMPTS) {
        setTimeout(() => void sendRef.current(nonce), 900 * pending.attempts);
        return;
      }
      pending.attempts = 0;
      setItemStatus(
        nonce,
        'failed',
        reply.error === 'rate_limited' ? 'Slow down a little' : 'Not sent',
      );
    },
    [roomId, setItemStatus],
  );

  useEffect(() => {
    liveRef.current = live;
    sendRef.current = send;
  });

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onMessage = (message: ChatMessagePayload) => {
      if (message.roomId !== roomId) return;
      if (message.clientNonce) pendingRef.current.delete(message.clientNonce);
      setMessages((prev) => mergeMessages(prev, [message]));
    };
    socket.on('chat:message', onMessage);
    return () => {
      socket.off('chat:message', onMessage);
    };
  }, [roomId]);

  // on (re)joining: fetch anything we missed, then flush the queue
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/rooms/${roomCode}/messages?limit=${PAGE_SIZE}`,
          { cache: 'no-store' },
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { items: ChatMessage[] };
        setMessages((prev) => mergeMessages(prev, data.items));
      } catch {
        /* offline: live messages still arrive */
      }
    })();
    for (const nonce of pendingRef.current.keys()) {
      void sendRef.current(nonce);
    }
    return () => {
      cancelled = true;
    };
  }, [live, roomCode]);

  // scrolls the list itself, never the page
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (prependHeightRef.current !== null) {
      list.scrollTop += list.scrollHeight - prependHeightRef.current;
      prependHeightRef.current = null;
    } else if (stickRef.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages]);

  async function loadOlderMessages() {
    const oldest = messages.find((m) => !m.id.startsWith('local:'));
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await fetch(
        `/api/rooms/${roomCode}/messages?cursor=${oldest.id}&limit=${PAGE_SIZE}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: ChatMessage[];
        nextCursor: string | null;
      };
      prependHeightRef.current = listRef.current?.scrollHeight ?? null;
      setMessages((prev) => mergeMessages(prev, data.items));
      setHasOlder(data.nextCursor !== null);
    } finally {
      setLoadingOlder(false);
    }
  }

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const content = input.trim();
    if (!content) return;

    const clientNonce = crypto.randomUUID();
    pendingRef.current.set(clientNonce, { content, attempts: 0, busy: false });
    stickRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: `local:${clientNonce}`,
        content,
        clientNonce,
        userId: currentUserId,
        userName: 'You',
        createdAt: new Date().toISOString(),
        status: 'sending',
      },
    ]);
    setInput('');
    void send(clientNonce);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {hasOlder && (
        <button
          type="button"
          onClick={loadOlderMessages}
          disabled={loadingOlder}
          className="mb-1 w-full rounded-[8px] border border-border/50 bg-background/70 py-1 text-[10.5px] text-muted-foreground transition-colors hover:bg-accent/40"
        >
          {loadingOlder ? 'Loading…' : 'Load older messages'}
        </button>
      )}

      <ul
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight <
            STICK_TO_BOTTOM_PX;
        }}
        aria-live="polite"
        className="max-h-[22rem] min-h-[8rem] flex-1 space-y-1.5 overflow-y-auto overscroll-contain rounded-[10px] border border-border/50 bg-background/70 p-2 [scrollbar-width:none] md:max-h-none md:min-h-0 [&::-webkit-scrollbar]:hidden"
        style={{ msOverflowStyle: 'none' }}
      >
        {messages.map((msg) => (
          <li
            key={msg.clientNonce ?? msg.id}
            className="rounded-[8px] border border-border/40 bg-background px-2 py-1.5"
          >
            <p className="truncate text-[10px] font-medium text-muted-foreground">
              {msg.userId === currentUserId ? 'You' : msg.userName}
            </p>
            <p className="break-words text-[11.5px] text-foreground">
              {msg.content}
            </p>
            {msg.status === 'sending' ? (
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Sending…
              </p>
            ) : null}
            {msg.status === 'failed' && msg.clientNonce ? (
              <button
                type="button"
                onClick={() => void send(msg.clientNonce!)}
                className="mt-0.5 text-[10px] text-rose-600"
              >
                {msg.error}. Retry
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      <form onSubmit={handleSend} className="mt-2 flex items-center gap-2">
        <input
          type="text"
          placeholder="Say something..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={1000}
          aria-label="Chat message"
          className="h-9 min-w-0 flex-1 rounded-[8px] border border-border/60 bg-background px-3 text-[12px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring/35"
        />
        <button
          type="submit"
          className="h-9 rounded-[8px] border border-border/60 bg-card/90 px-3 text-[11.5px] font-medium text-foreground transition-colors hover:bg-accent/60"
        >
          Send
        </button>
      </form>
    </div>
  );
}

// — chat.tsx: Room chat UI — history via REST, live messages via socket, optimistic send with retries.
