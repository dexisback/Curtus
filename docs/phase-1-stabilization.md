# Phase 1: Stabilization (final plan)

Status: **final**. Decisions locked on 2026-12-10.

Goal: every core flow works correctly and in real time, with no refreshes, ghost state, silent data errors, or red error popups. Phase 1 fixes what exists. New features belong to later phases.

How this plan gets executed:
- The work is split into 7 workstreams (WS0–WS6), done in order. Each one ends at a checkpoint (CP0–CP5) where I stop, summarise the changes, and you commit. I don't run git.
- `npm run check` and `npm test` must pass at every checkpoint.
- For manual QA I'll ask you to start the dev servers. If I start one to verify something, I stop it again afterwards.
- Code style follows `.cursor/rules.md`: Zod everywhere, no over-engineering, and only short comments beside a line, and only where needed.

---

## 1. Locked decisions

| # | Decision |
|---|---|
| D1 | **Video moves to LiveKit Cloud**, an SFU. The project URL is `wss://ss-provider-sf6572ed.livekit.cloud`. `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` are in your local `.env`. Only the Next.js app (Vercel) needs them; the socket server never talks to LiveKit. TURN, reconnection, adaptive quality and simulcast all come from LiveKit. The P2P mesh code is deleted. |
| D2 | **The study day resets at a fixed 05:00 IST for every user.** Settings shows a timezone dropdown that's greyed out with a "Coming soon" badge and the note *"All study time resets at 5 AM IST. Timezones coming soon."* The time code takes a timezone parameter (default `Asia/Kolkata`), so per-user zones later only change how it's set. |
| D3 | **Timer liveness uses a heartbeat.** The session ends at the last heartbeat after 5 minutes of silence. Background tabs keep counting. Closing one tab doesn't stop the timer while another tab is still open. Socket disconnects never affect the timer. |
| D4 | **Exact seconds are stored everywhere** (sessions, daily stats, lifetime, leaderboards). Sessions under 10 s are discarded as accidental taps. |
| D5 | **New room codes use uppercase letters only, and join is case-insensitive.** `/room/CODE` is an invite link, including for private rooms (it shows a "Join room?" screen). |
| D6 | **The room session persists across the app.** Once you enter a room you stay in it, with presence, camera and timer link, on every page until you press **Exit room**. A pill in the top-right navbar shows `● 01:23:45 · Room name`. "Exit room", which ends your session, and "Leave room permanently", which deletes your membership, become separate actions. |

**About the LiveKit region:** the project's data region is the United States, while most users will be in India. I'll measure connection latency from India during WS4 QA. If media turns out to be pinned to the US, we revisit the project region before launch.

---

## 2. Target architecture after Phase 1

```
Browser ──REST/RSC──► Next.js (Vercel)
   │                    ├─ owns the timer lifecycle (start/stop/heartbeat/finalize)
   │                    ├─ owns membership (join/leave/kick/roles/delete)
   │                    ├─ mints LiveKit tokens (camera-only grants)
   │                    └─ pushes events ──HMAC──► socket server /internal/events
   │
   ├──WebSocket──► Socket server (Render)
   │                    ├─ in-memory room runtime: participants, online, camera flags, watchers
   │                    ├─ chat
   │                    └─ fans out events: member joined/left/updated, timer, kick, delete
   │
   └──WebRTC──► LiveKit Cloud (all camera media; TURN included)

Redis: live timer sessions + heartbeats, today-seconds, leaderboard ZSETs, rate limits
Postgres: durable data (sessions, daily stats, streaks, rooms, members, chat)
```

Ownership rules that remove whole classes of bugs:
- Only the Next API writes timer state. The socket server never finalizes a session.
- Only the socket server knows who is in a room right now. That lives in memory, so a restart can't leave ghost members behind.
- Only LiveKit carries media. There is no hand-written signaling.

---

## 3. Bug register

P0 means a core flow is broken or data is corrupted. P1 is clearly wrong behaviour. P2 is hygiene.

### Rooms, realtime, video

| ID | Sev | Bug | Root cause | Fixed in |
|---|---|---|---|---|
| R1 | P0 | New joiners don't appear until refresh | `components/room/room-client.tsx:107`: `const [members] = useState(initialMembers)` is never updated. The `presence.memberIds` it receives is ignored. | WS3 |
| R2 | P0 | Members who aren't on the room page show 00:00:00 and "not studying" | Presence only carries stats for online members. `room-client.tsx:274` falls back to 0. | WS3 |
| R3 | P0 | You can't see anyone's camera unless your own camera is on | `use-room-video.ts:229` drops offers when there's no local stream. `media:join` only returns camera-on peers. | WS4 |
| R4 | P0 | Video fails across different networks | Only a Google STUN server is configured and there's no TURN (`use-room-video.ts:12`). | WS4 |
| R5 | P0 | Red errors and broken negotiation | Signaling is sent to `user:{id}` (`events.ts:839/860/881`), which reaches every tab and device that user has open, so several answers come back for one offer. Nothing handles glare. The async client handlers aren't wrapped in try/catch, so their errors become unhandled rejections, which show up as the dev overlay. | WS3, WS4 |
| R6 | P1 | Ghost "camera on" | Camera state is stored per user in Redis, not per socket. It survives a refresh or a tab close and counts toward the 4-camera cap. | WS3, WS4 |
| R7 | P1 | Spurious server errors on every mount and unmount | `stop()` always emits `media:leave` and `room:video-state:false` (`use-room-video.ts:118`). | WS4 |
| R8 | P1 | "Could not start video." after an 8-second hang | Server handlers have no try/catch, so the ack never fires on a Redis or DB hiccup. | WS3 |
| R9 | P1 | Slow video setup and out-of-order signaling | About 5 awaits, including a Prisma query, for every signaling message. | WS3, WS4 |
| R10 | P1 | Ghost members after a socket-server crash or redeploy | `room:*:members` and `room:*:videoEnabled` stay in Redis until 05:00. | WS3 |
| R11 | P2 | Presence traffic grows with the square of room size | A 15-second `presence:refresh` keepalive plus 3-shot bursts, each re-broadcasting the whole room (`room-client.tsx:165,214`). | WS3 |
| R12 | P1 | Kick, role change, leave and room delete aren't pushed live | Kicks are evicted lazily (up to 15 s). A deleted room keeps its members, and chat fails. | WS3 |
| R13 | P2 | The dashboard's presence listener never fires | The dashboard socket isn't joined to those rooms (`features/dashboard/components/leaderboard.tsx` ~line 172). | WS0, WS3 |
| R14 | P1 | Private invite links don't work, and codes are easy to mistype | `app/room/[code]/page.tsx:52` redirects non-members. Codes are mixed-case (`lib/room-code.ts`). | WS3 |
| R15 | P2 | Camera captures at default resolution (often 720p30) | No capture constraints. | WS4 |
| R16 | P0 | Being in a room only exists while the room page is open. Navigating away exits the room and turns the camera off, and closing the room window can stop the timer. There's no "still in a room" indicator anywhere. | `RoomClient` owns presence and video, and its unmount cleanup sends `room:leave` and calls `stopVideo()`. The timer stopping is T1. "Leave" deletes your membership instead of ending the session. | WS3 §3.10, WS4 |
| R17 | P1 | Study sessions are never attributed to the room they happened in | `lib/study-live-session.ts:124` always writes `roomId: null`. | WS1, WS3 §3.10 |

### Timer and stats integrity

| ID | Sev | Bug | Root cause | Fixed in |
|---|---|---|---|---|
| T1 | P0 | The timer stops when a socket disconnects: a tab closes, the network blips, or the socket server redeploys (which hits everyone at once) | `server/src/events.ts:1083`. The disconnect handler deletes and finalizes the REST timer's key. | WS1 |
| T2 | P0 | Leaderboard exploit | `lib/study-live-session.ts:60`: `max(1, floor(sec/60))`. Every start/stop pair earns at least 1 minute, which works out to about 22 credited minutes per real minute. | WS1 |
| T3 | P1 | Different screens show different totals | Tiles use Redis seconds, while leaderboards and `DailyStats` use floored minutes. | WS1 |
| T4 | P1 | Double credit when two tabs stop at the same moment | `takeLiveSession` does a get followed by a del (`lib/study-live-session.ts:99-104`), which isn't atomic. | WS1 |
| T5 | P1 | Browser closed mid-timer | No liveness signal: credited up to the 4-hour reconcile cap, or lost entirely when the 12-hour TTL expires. | WS1 |
| T6 | P1 | Finalize logic exists in 4 copies, and the reconcile copy skips the streak and Redis counters | `lib/study-live-session.ts`, the socket server's `finalizeSession`, the disconnect handler, and the reconcile job. | WS1 |
| T7 | P2 | The inactivity auto-stop over-credits | It credits up to the auto-stop, including the 2-minute unanswered window. | WS1 |
| T8 | P1 | Other tabs and devices learn about timer changes up to 60 s late | Polling and window focus only. | WS1, WS3 |
| T9 | P2 | Socket handlers the client never calls still change state | `session:started`, `session:stopped`, `ping:send`. | WS1 |

### Study day and leaderboards

| ID | Sev | Bug | Root cause | Fixed in |
|---|---|---|---|---|
| L1 | P0 | The day resets at 05:00 server time, which is UTC (10:30 IST), not 05:00 IST | `setHours(5)` runs on UTC servers. | WS2 |
| L2 | P1 | The weekly leaderboard rebuild writes to a key nothing reads | The job writes `lb:weekly:YYYY-MM-DD`; readers use `lb:weekly:YYYY-Www` (`rebuild-leaderboards/route.ts:79`). | WS2 |
| L3 | P2 | The rebuild job builds its keys by hand with a `lte: now` window | Doesn't use the shared helpers. | WS2 |
| L4 | P1 | The streak reset job uses the server's "yesterday", and streaks look stale between runs | `recompute-streaks/route.ts`. | WS2 |
| L5 | P2 | Period, leaderboard and streak logic is duplicated | `lib/*` and `server/src/*`. | WS1 |

### Hygiene and security

| ID | Sev | Item | Fixed in |
|---|---|---|---|
| H1 | P2 | Dead code: `room-video-provider.tsx` (798 lines), `use-dashboard-room-video.ts`, `member-list.tsx`, empty `features/*/index.ts` barrels, `app/room/[code]/video-call/*`, and the unused `/api/stats/me` and `/api/rooms/me` | WS0 |
| H2 | P2 | Untracked media in the repo root (`curtus-demo/`, a 14 MB mp4, an aac file, PNGs, `REPORT.md`) | WS0 |
| H3 | P2 | `/diag` and `/metrics` on the socket server are public | WS0 |
| H4 | P2 | The socket-token HMAC comparison isn't timing-safe (`lib/socket-auth-token.ts:28`, `server/src/socket-auth-token.ts:12`), and it reuses `BETTER_AUTH_SECRET` | WS0 |
| H5 | P2 | Socket CORS accepts every `*.vercel.app` origin | WS0 |
| H6 | P1 | Dock links point to the wrong pages: "Library" goes to `/dashboard` and "Focus" goes to `/rooms` (`components/floatingDock.tsx:49-56`) | WS0 |
| H7 | P2 | Chat puts a `<div>` inside a `<ul>`, and `scrollIntoView` scrolls the whole page | WS3 |
| H8 | P2 | The README describes the mesh architecture | WS6 |

---

## 4. Workstreams

### WS0: Cleanup and hardening (S) → CP0
1. Delete:
   - `components/room-video-provider.tsx`
   - `components/room/member-list.tsx`
   - `app/room/[code]/video-call/`
   - `features/*/index.ts` barrels that have no exports
   - `/api/stats/me` and `/api/rooms/me`, after confirming nothing calls them
2. Remove the dashboard's dead video and presence plumbing: `use-dashboard-room-video.ts` and its use in `features/dashboard/components/leaderboard.tsx` (R13).
3. Add `/curtus-demo/`, `/*.mp4`, `/*.aac`, the root `*.png` screenshots and `/REPORT.md` to `.gitignore`.
4. Fix the dock links: Library → `/library`, Focus → `/dashboard#focus` (H6).
5. Socket server:
   - Require `Authorization: Bearer $METRICS_TOKEN` on `/metrics`, and delete `/diag`.
   - Allow only the origins in `SOCKET_ALLOWED_ORIGINS`, plus a project-prefix pattern for Vercel previews.
   - Use `timingSafeEqual` in both token verifiers.
   - Add a dedicated `SOCKET_TOKEN_SECRET`, falling back to `BETTER_AUTH_SECRET` during rollout.

**Done when:** the checks pass, no imports of deleted files remain, and the app behaves as before.

### WS1: Timer integrity (L) → CP1
**1.1 Migration A (additive only; shared with WS2):**
- `FocusSession`:
  - add `startedAt DateTime?` and `durationSec Int`;
  - its `id` becomes the live session's UUID, so finalizing twice is idempotent.
- `DailyStats`: add `studyDate DateTime @db.Date` and `totalSeconds Int`, with a unique index on `(userId, studyDate)`.
- `User`: add `lifetimeFocusSeconds Int`.
- `Streak`: add `lastActiveStudyDate DateTime @db.Date`.
- Backfill with SQL:
  - multiply minutes by 60;
  - `studyDate = (date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date`.

  Both production rows (written at 05:00 UTC) and dev rows (written at 05:00 IST) map to the correct date.
- Old columns are dual-written during rollout and dropped later in Migration B.

**1.2 One finalize function**, `lib/timer/finalize.ts`, replacing all 4 copies (T6, L5):
- `finalizeSession({ userId, sessionId, startedAt, endedAt, roomId, reason })`.
- Exact seconds. Sessions under 10 s are discarded (fixes T2 and T3).
- Sessions crossing 05:00 IST are split, with one `DailyStats` upsert per study date.
- One transaction:
  - create the `FocusSession`;
  - upsert `DailyStats`;
  - increment `lifetimeFocusSeconds`;
  - update the streak (a pure function).
- After commit: `INCRBY user:{id}:sec:{studyDate}` and `ZINCRBY` on the daily, weekly and monthly leaderboards. If these fail, the rebuild job repairs them.

**1.3 Live session and heartbeat (D3):**
- Redis keys:
  - `user:{id}:live`: `{ sessionId, startedAt, roomId }`
  - `user:{id}:live:seen`: last heartbeat timestamp, TTL 10 min
- `start`:
  - Idempotent: if a session that isn't stale is already running, it returns that one, so start from a second tab is a no-op.
  - Records the active room, validated against membership (R17).
- `stop`:
  - Claims the session atomically with `GETDEL`, so only the winning caller finalizes (fixes T4).
  - Accepts an optional `endedAt`, clamped to `[startedAt, now]`, which the inactivity guard uses (T7).
- `heartbeat` (`{ action: "heartbeat", sessionId, roomId }`):
  - Sent every 60 s while active, including from background tabs.
  - Carries the current active room, so moving between rooms updates attribution (R17).
- **A session is stale when no heartbeat has arrived for more than 5 minutes.** It is finalized with `endedAt = lastSeen`:
  - lazily in `readTimerState`, which returns `endedReason: "stale"` so the UI can show a toast;
  - by the reconcile job, which moves to every 2 minutes and calls the same function.
- A 12-hour hard cap stays as a backstop.
- Separate rate limiters: about 10/min for heartbeats and about 20/min for toggles.
- Each successful start or stop pushes a `timer.changed` event through the bridge (section 3.4).

**1.4 Client (`StudyTimerProvider`):**
- Optimistic toggle with revert and a toast on failure, plus a guard against double clicks.
- Instant cross-tab sync with `BroadcastChannel("curtus:timer")`. Cross-device sync comes from `timer:changed` over the socket (T8).
- A heartbeat loop runs while active and sends the active room id from `ActiveRoomProvider`.
- The inactivity guard sends `endedAt` set to the moment the prompt appeared.

**1.5 Socket server:**
- Delete the `session:*` and `ping:send` handlers, the disconnect finalization, `finalizeSession`, and `server/src/{leaderboard,streak,periods}.ts` (T1, T9, L5).
- On disconnect the server only cleans up presence.

**Done when:**
- Closing one of two tabs leaves the timer running.
- Killing the socket server doesn't affect any timer.
- Closing the browser mid-session gets the session finalized within 7 minutes, ending at the last heartbeat (±60 s).
- 50 rapid start/stops credit only real seconds.
- A simultaneous stop from two tabs creates exactly one `FocusSession`.
- Tile, leaderboard and profile totals match to the second.
- A session started inside a room appears under that room's name in Profile → recent sessions.

### WS2: Study day and leaderboards (M) → CP2
**2.1** `lib/time/study-day.ts`: pure functions that don't depend on the server's timezone and never call `setHours`.
- `STUDY_DAY_TZ = "Asia/Kolkata"` and `STUDY_DAY_RESET_HOUR = 5`.
- `getStudyDate(instant, tz = STUDY_DAY_TZ)` returns the IST date of `instant − 5h` as `YYYY-MM-DD`, computed with `Intl.DateTimeFormat`.
- `studyDayStartInstant(studyDate)`, `addDays`, `isoWeekKey`, `monthKey`, `weekDates`.

**2.2** All Redis keys live in `lib/redis-keys.ts`:
- `lb:d:{date}`, `lb:w:{isoWeek}`, `lb:m:{YYYY-MM}`
- `user:{id}:sec:{date}`, `user:{id}:live`, `user:{id}:live:seen`

TTLs are fixed durations, with no "seconds until 5 am" maths.

**2.3** Leaderboards read the current IST date, week and month. The DB fallback queries `studyDate` ranges.

**2.4** The rebuild job uses the shared helpers to rebuild today's and yesterday's daily keys and the current week and month keys, then swaps each in with an atomic `RENAME` (fixes L2 and L3).

**2.5** Streaks are computed when read: `effective = lastActiveStudyDate >= yesterday ? current : 0`. The `recompute-streaks` job and its QStash schedule are deleted (L4).

**2.6** Update every consumer:
- `profile/page.tsx`, `users/[id]/activity`, `sessions`
- the leaderboard page, client and route
- `room-timer-boards`, `profile-modal`, `todo-component`, `study-time-format`

**2.7** Settings gets a "Timezone" row:
- a dropdown showing "Asia/Kolkata (IST, UTC+5:30)", disabled and greyed out, with `aria-disabled` and a "Coming soon" badge;
- helper text: *"All study time resets at 5 AM IST. Timezones coming soon."*

It uses the same row component as the other settings, and nothing is saved from it.

**Done when:**
- Unit tests show the date flipping at exactly 05:00 IST (23:30 UTC), with the same result when the process `TZ` is UTC and when it's IST.
- A 04:30→05:30 IST session splits 30/30.
- A test asserts that the rebuild job's keys equal the keys readers use.
- The Settings row renders as described.

### WS3: Realtime rooms and the persistent room session (L) → CP3
**3.1 In-memory room runtime on the socket server:**
`rooms: Map<roomId, { participants: Map<userId, { socketId, camera }>, watchers: Set<socketId> }>`
- No ghosts by construction (fixes R6 and R10). On boot, legacy `room:*` Redis keys are deleted once.
- The camera cap (`ROOM_CAMERA_LIMIT`, default 4) is enforced atomically, because Node is single-threaded.
- Horizontal scaling (the Redis adapter) is out of scope and documented.

**3.2 Typed protocol v2.** It lives in `shared/realtime-protocol.ts` and is imported by both the app and the server, with zod schemas for every event. Clients send `auth.v = 2` in the handshake; older clients get `client_outdated` and reload.

| Direction | Event | Payload / purpose |
|---|---|---|
| client → server | `room:join` | `{ roomId }`. The ack returns a full snapshot. |
| client → server | `room:exit` | Ends the session, not the membership. |
| client → server | `room:watch` | `{ roomIds }`, for the dashboard and `/rooms` boards, checked against membership. |
| client → server | `camera:set` | `{ roomId, on }`. The ack is the gate for a camera slot. |
| client → server | `chat:send` | |
| server → client | `room:snapshot` | All DB members (profile and role), per-member stats (active, `startedAt`, `todaySeconds`), the online set and the camera set. |
| server → client | `member:joined` | |
| server → client | `member:left` | |
| server → client | `member:updated` | |
| server → client | `presence:online` | |
| server → client | `presence:camera` | |
| server → client | `member:timer` | |
| server → client | `room:kicked` | |
| server → client | `room:deleted` | |
| server → client | `session:replaced` | |

Rooms are now driven by events instead of polling. The 15-second keepalive and the refresh bursts are deleted (fixes R1, R2 and R11).

**3.3** One active session per user per room. When a second tab joins, the first receives `session:replaced` and shows "Active in another tab — Use here". This removes the multi-tab half of R5.

**3.4 Bridge from Next.js to the socket server.** A `POST /internal/events` endpoint, signed with an HMAC of the body and a timestamp (`INTERNAL_EVENTS_SECRET`). Next routes call it with `after()`, so the response is never delayed. It carries:
- `member.joined`, from REST join and from the auto-join on the invite page
- `member.left`, `member.kicked`, `member.role_changed`, `room.deleted`
- `timer.changed`: the socket server looks up the user's rooms and emits `member:timer` to each of those room channels that currently has listeners

Membership is validated once at join and cached in `socket.data`. Kicks and deletes arrive by push, so no message is checked against the database any more (fixes R9 and R12).

**3.5 Error handling:**
- Server: a `handle(event, schema, fn)` wrapper gives every handler zod parsing, try/catch, a guaranteed ack with an error code, metrics and a span (fixes R8).
- Client: an `emitWithAck(event, payload, timeoutMs)` helper built on `socket.timeout().emitWithAck()`, and every listener is wrapped. No unhandled rejections (R5).

**3.6** A `useRoomRealtime` reducer applies snapshots and deltas, producing members, online, cameras and timers. Your own tile still goes through `mergeSelfStudyTimer`.

**3.7** The dashboard and `/rooms` boards subscribe with `room:watch` and apply `member:timer` live. The 60-second poll stays only as a fallback while the socket is down.

**3.8 Invites and codes (D5, R14):**
- New codes use uppercase letters only.
- Lookup tries an exact match first, then a case-insensitive match if it's unique.
- `/room/CODE` shows a "Join {room}?" screen to non-members.
- The room header gets a "Copy invite link" button.

**3.9** Chat: valid list markup, scrolling inside its own container (H7), and graceful handling of `room:deleted`.

**3.10 Persistent room session and navbar pill (fixes R16 and R17; D6).**

*Ownership.* A new `ActiveRoomProvider` sits in `app/providers.tsx`, the only common parent of `/room/*` and the dashboard pages.
- It owns `activeRoom = { id, code, name }`.
- It owns the socket participation and the `useRoomRealtime` state, so room state stays current while you're on other pages and returning to the room is instant.
- In WS4 it also takes over the LiveKit connection.
- It does nothing when there's no active room or no session.
- The room page becomes a view of the provider. Unmounting the page never sends `room:exit` or stops the camera.

*State machine.* `idle → joining → live → reconnecting → live`. From `live`, `exit` goes back to `idle`, and so do `kicked` and `deleted` (each with a toast).

*Entering and exiting:*
- Opening `/room/CODE` enters that room.
- Only one room can be active: entering room B exits room A first.
- **Exit room** sends `room:exit`, turns the camera off and disconnects LiveKit. It's available on the pill menu and in the room header.
- **Leave room permanently** deletes the membership. It lives in the room's overflow menu and asks for confirmation.
- Closing the last tab disconnects the socket, which ends presence straight away. The timer follows D3.

*Surviving a refresh.* `activeRoom` is kept in `sessionStorage`. A refresh rejoins automatically; a new tab or the next day doesn't.

*Navbar pill.* It sits in the top-right cluster of `components/dashboard-navbar.tsx`, before the D-day chip. The room page has no navbar and shows its own header instead.
- Content: `● 01:23:45 · Room name`. The time is your study time today, the same number shown on your tile and in the dock, ticking while the timer runs.
- States:

  | State | Dot | Text |
  |---|---|---|
  | Studying | green, pulsing | live time |
  | In the room, not studying | grey | "In room" |
  | Reconnecting | amber | "Reconnecting…" |

  A small camera icon appears while your camera is on.
- Interaction: clicking the pill goes to `/room/CODE`. A chevron opens a menu with "Go to room", "Turn camera off" (when it's on) and "Exit room".
- Mobile: it collapses to a dot and the time, and the room name appears in the menu.
- Motion: it enters and leaves with a spring (opacity and y), respects `prefers-reduced-motion`, and the time uses tabular numbers so the digits don't jitter.

*Timer attribution (R17).*
- The heartbeat and `start` send `activeRoom.id`. The server validates membership and stores it on the live session.
- The finalized session is credited to the last valid room.
- Exiting a room doesn't stop the timer, because the timer is personal.

**Done when:**
- A is in a room. B joins by code, and A sees B's tile in under 500 ms without refreshing.
- When B exits, B's online dot clears in under 1 s for everyone else. When B leaves permanently, B's tile animates out.
- Members who aren't online show correct today time. When C starts a timer from the dashboard, A's room view shows C as active within 1 s.
- Moving from the room to the dashboard, leaderboard and settings keeps you in the room: others still see you online, studying and with camera on, and the pill shows the live time and room name.
- Refreshing on the dashboard rejoins the room and brings the pill back.
- "Exit room" from the pill clears your presence for others within 1 s.
- Entering a second room exits the first.
- After a socket-server restart, clients reconnect and resync with no ghosts.
- A kicked user is redirected within 1 s with a toast, even while on another page.
- An idle room sends no presence traffic.
- Opening the same room in a second tab shows "Active in another tab" in the first.

### WS4: Video on LiveKit (L) → CP4
**4.1** Packages: `livekit-server-sdk` (Next API) and `livekit-client` (browser). The env vars are server-only (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). The token route returns `{ token, url }`, so no `NEXT_PUBLIC_` variable is needed.

**4.2** `POST /api/rooms/[code]/video/token`:
- Requires a session and room membership.
- The token:
  - identity is the user id; name and image go in the metadata;
  - the grant is for room `room_{roomId}`, allows subscribing, and allows publishing only `[CAMERA]`. **A microphone can't be published, and the LiveKit server enforces that.** Data publishing is off.
  - lives for 1 hour; the client fetches a new one if a reconnect needs it.
- Rate limited.

**4.3** Camera slots: the `camera:set` ack from the WS3 runtime is the gate before publishing. Slots are released on camera off, exit or disconnect. The cap is `ROOM_CAMERA_LIMIT` (4), which can be raised without code changes. A server-side LiveKit webhook backstop is deferred to Phase 2.

**4.4** `ActiveRoomProvider` owns one LiveKit `Room` (`adaptiveStream`, `dynacast`):
- It connects on entering a room and disconnects on exit, never when a page unmounts (R16). Your camera keeps publishing on other pages, and remote tracks are only rendered on the room page.
- Viewers subscribe whether or not their own camera is on (fixes R3). TURN, ICE restarts and reconnection come from LiveKit (fixes R4 and R5).
- Publishing uses 360p at 15 fps with simulcast (fixes R15). Turning the camera off stops the track, so the camera light goes off.
- Tile states: off (avatar), connecting (shimmer), live, weak connection (from `ConnectionQuality`), and error with a "Retry" button.
- Camera errors get human-readable messages:
  - `NotAllowedError`: "Camera blocked: allow it from the address bar"
  - `NotReadableError`: "Camera is in use by another app or tab"
  - `NotFoundError`: "No camera found"
  - insecure context: "Video needs HTTPS"
- Sources of truth: in the room view, LiveKit publications drive the tiles. `presence:camera` drives the dashboard badges and the pill's camera icon.

**4.5** Delete all of the mesh code:
- the server's `media:*` and `room:video-state` handlers
- the Redis `videoEnabled` keys
- the mesh logic in `use-room-video.ts`
- `NEXT_PUBLIC_RTC_ICE_SERVERS_JSON`

**Done when:**
- Two users on different networks (home Wi-Fi and a 4G hotspot) see each other within 3 s, including when the viewer's own camera is off.
- Going from the room to the dashboard and back keeps your camera live for others the whole time.
- Toggling the camera 10 times quickly causes no errors and no stuck tiles.
- A refresh restores video within 3 s.
- After a 10-second network drop, video recovers on its own.
- A microphone can't be published even from devtools.
- The QA matrix runs with zero unhandled rejections.
- Latency from India is measured (see the region note under D1).

### WS5: UX polish on the fixed flows (M) → CP5
- Toasts (`sonner`) for:
  - kicked, room deleted
  - session ended after inactivity or lost connection
  - camera errors, join errors
  - link copied
- Tiles enter and leave with `AnimatePresence` and layout animations, and respect reduced motion.
- Join-by-code: the input auto-uppercases, handles paste, and validates inline.
- When you're the only one in a room, show "Share the code to study together" with a copy button.
- A connection indicator in the room header ("Live" or "Reconnecting…") that mirrors the pill's state.

### WS6: Tests, QA, docs (runs alongside every workstream)
- **Unit tests:**
  - study day: the 05:00 IST boundary, process TZ independence, splitting
  - finalize: idempotency, discarding short sessions
  - Redis key helpers, leaderboard normalisation, streak-on-read
  - the room reducer
  - the server room runtime: join, exit, replace, camera cap
  - the `ActiveRoomProvider` state machine
- **Integration tests:**
  - the socket protocol against a real in-process socket.io server, with Prisma and Redis mocked: snapshot, bridge events, kick, session replaced
  - the study-timer API: start, stop, heartbeat, stale finalize, a simultaneous double stop
  - bridge HMAC authentication
  - the LiveKit token route grants
- **End-to-end tests (Playwright, new dev dependency):** two browser contexts using Chrome's fake media flags, covering:
  - the live tile appearing on join
  - a viewer seeing the camera with their own camera off
  - the room persisting through navigation, plus the pill
  - kick
  - timer sync across tabs
- **Manual QA matrix:**
  - browsers: Chrome, Firefox, Safari desktop, iOS Safari, Android Chrome
  - networks: the same network and different networks
  - two tabs open as the same user
  - a socket-server restart
  - a throttled slow-3G connection
- **Docs:** update the README architecture section and `.env.example`.

---

## 5. Environment and infrastructure checklist

| Variable | Where | Purpose |
|---|---|---|
| `LIVEKIT_URL` | local ✅, Vercel | `wss://ss-provider-sf6572ed.livekit.cloud` |
| `LIVEKIT_API_KEY` | local ✅, Vercel | Already in `.env` |
| `LIVEKIT_API_SECRET` | local ✅, Vercel | Already in `.env`. Add it to Vercel by hand. |
| `INTERNAL_EVENTS_SECRET` | local, Vercel, Render | HMAC for the bridge (one random value shared by both sides) |
| `SOCKET_INTERNAL_URL` | Vercel | Base URL for the bridge. Defaults to `NEXT_PUBLIC_SOCKET_URL`. |
| `SOCKET_TOKEN_SECRET` | local, Vercel, Render | Socket auth token. Falls back to `BETTER_AUTH_SECRET`. |
| `SOCKET_ALLOWED_ORIGINS` | Render | Comma-separated list of allowed origins |
| `METRICS_TOKEN` | Render, Grafana scrape config | Protects `/metrics` |
| `ROOM_CAMERA_LIMIT` | Render | Default 4 |
| `NEXT_PUBLIC_RTC_ICE_SERVERS_JSON` | remove everywhere | No longer used |

QStash: reconcile every 2 minutes, rebuild leaderboards hourly, and delete `recompute-streaks`.

---

## 6. Execution order

```
WS0 cleanup ─► WS1 timer ─► WS2 study day ─► WS3 realtime + room session ─► WS4 LiveKit ─► WS5 polish
   (CP0)          (CP1)         (CP2)                 (CP3)                     (CP4)          (CP5)
WS6 tests are written inside each step, not at the end.
```
WS1 and WS2 share Migration A. WS3 has to land before WS4, because video lives in `ActiveRoomProvider` and depends on camera slots.

## 7. Migrations and deploy sequence
1. **Migration A**, additive only, with backfill.
2. **Deploy the Next app.** It reads the new columns and dual-writes the old ones, so a rollback stays safe. Add the LiveKit and bridge env vars on Vercel first.
3. **Deploy the socket server** (protocol v2). Outdated clients are told to reload.
4. **Update the QStash schedules** (section 5), then **run the rebuild job once**.
5. **After about a week of stable running, Migration B** drops `durationMin`, `totalMinutes`, `date`, `lifetimeFocusMinutes` and `lastActiveDate`.

## 8. Out of scope (Phase 2 candidates)
- Per-user timezones: enable the greyed-out Settings row and add a `timezone` column
- A LiveKit webhook backstop for camera limits, and room-level video analytics
- Live totals on the global leaderboard (counting sessions still in progress)
- Scaling the socket server horizontally (Redis adapter)
- A real friend system (it currently piggybacks on `Ping`), invite management, room settings (rename, privacy)
- A marketing landing page (`/` currently redirects to `/login`)
- Notifications, plus observability dashboards and alerts
