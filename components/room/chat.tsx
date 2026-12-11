'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { m } from 'motion/react';
import { ArrowUp } from 'lucide-react';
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

const NAME_COLORS = [
  'text-sky-700 dark:text-sky-300',
  'text-violet-700 dark:text-violet-300',
  'text-emerald-700 dark:text-emerald-300',
  'text-amber-700 dark:text-amber-300',
  'text-rose-700 dark:text-rose-300',
  'text-teal-700 dark:text-teal-300',
];

/** Same color for the same person, every time. */
function nameColor(userId: string) {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return NAME_COLORS[Math.abs(hash) % NAME_COLORS.length];
}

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
  const listRef = useRef<HTMLDivElement>(null);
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight <
            STICK_TO_BOTTOM_PX;
        }}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain py-3 [mask-image:linear-gradient(to_bottom,transparent,#000_1.25rem)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ msOverflowStyle: 'none' }}
      >
        {hasOlder && (
          <button
            type="button"
            onClick={loadOlderMessages}
            disabled={loadingOlder}
            className="mx-auto mb-2 shrink-0 rounded-full px-3 py-1 text-[10.5px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
          >
            {loadingOlder ? 'Loading…' : 'Load older messages'}
          </button>
        )}

        {messages.length === 0 ? (
          <p className="m-auto text-center text-[11.5px] text-muted-foreground">
            No messages yet. Say hi to the room.
          </p>
        ) : (
          <ul aria-live="polite" className="mt-auto flex flex-col gap-1.5">
            {messages.map((msg) => {
              const mine = msg.userId === currentUserId;
              return (
                <li
                  key={msg.clientNonce ?? msg.id}
                  className="flex flex-col items-start"
                >
                  <p
                    className={
                      'w-fit max-w-full rounded-[18px] px-3 py-1.5 text-[12px] leading-[1.45] text-foreground [overflow-wrap:anywhere] ' +
                      (mine
                        ? 'bg-cta/15 dark:bg-cta/20'
                        : 'bg-foreground/[0.055] dark:bg-foreground/[0.08]') +
                      (msg.status === 'sending' ? ' opacity-60' : '') +
                      (msg.status === 'failed'
                        ? ' ring-1 ring-inset ring-rose-500/40'
                        : '')
                    }
                  >
                    <span
                      className={
                        'mr-1.5 font-semibold ' + nameColor(msg.userId)
                      }
                    >
                      {mine ? 'You' : msg.userName}
                    </span>
                    {msg.content}
                  </p>
                  {msg.status === 'failed' && msg.clientNonce ? (
                    <button
                      type="button"
                      onClick={() => void send(msg.clientNonce!)}
                      className="ml-3 mt-0.5 text-[10.5px] text-rose-600 dark:text-rose-400"
                    >
                      {msg.error}. Retry
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <form
        onSubmit={handleSend}
        className="relative shrink-0 border-t border-border/50 pt-4"
      >
        <input
          type="text"
          placeholder="Say something..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={1000}
          aria-label="Chat message"
          className="h-10 w-full rounded-full border border-border/60 bg-background/80 pl-4 pr-12 text-[12px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/35"
        />
        <m.button
          type="submit"
          whileTap={{ scale: 0.94 }}
          disabled={!input.trim()}
          aria-label="Send"
          className="app-cta-surface absolute bottom-1 right-1 flex h-8 w-8 items-center justify-center rounded-full text-cta-foreground disabled:opacity-40"
        >
          <ArrowUp size={15} strokeWidth={2.2} />
        </m.button>
      </form>
    </div>
  );
}

// — chat.tsx: Room chat UI — history via REST, live messages via socket, optimistic send with retries.
