<div align="center">
  <!-- TODO: Replace with your actual logo if you have one -->
  <!-- <img src="./public/logo.png" alt="Curtus Logo" width="120" /> -->
  
  <h1>Curtus</h1>
  <p><strong>A polished, web-based collaborative focus and study environment.</strong></p>

  <p>
    <a href="https://github.com/yourusername/ss-provider/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-AGPL%20v3-blue.svg" alt="License"></a>
    <a href="https://nextjs.org/"><img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js" alt="Next.js"></a>
    <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-Ready-blue?logo=typescript" alt="TypeScript"></a>
  </p>
</div>

<br />



<br />

## About

Curtus is a web-based platform designed to facilitate focused study and accountability. Made with a calm and polished user interface, it provides shared virtual spaces where users can work collaboratively in real-time.

Whether you're studying for exams or just need a quiet place to get work done alongside others, Curtus helps you stay on track without getting distracted.

---

## Screenshots


<div align="center">
  <img width="1895" height="916" alt="dashboard-final" src="https://github.com/user-attachments/assets/54d8f949-b5bf-4857-8626-4ceb9990ab63" />

</div>
<br />
<div align="center">  
<img width="1914" height="933" alt="settings" src="https://github.com/user-attachments/assets/99df9931-5aa1-44f0-8d9b-9a092abb2fc4" />
<img width="1903" height="919" alt="leaderboard-final" src="https://github.com/user-attachments/assets/faceaad7-24eb-40bb-9e08-962f4974781f" />
<img width="1080" height="530" alt="room-final" src="https://github.com/user-attachments/assets/d0a41b15-91f8-4e6f-91aa-53284b6bef9d" />


</div>

---

## Features

- **Study Rooms**: Join open community rooms or create private, invite-only rooms for you and your friends.
- **Video, Voice & Chat**: Camera and microphone over [LiveKit](https://livekit.io/), alongside real-time text chat. The mic starts off and stays on as you move around the app.
- **Stay in your room**: Browse the rest of the app without leaving. A navbar pill shows your room and live study time.
- **Focus Timer**: Built-in study timers to track your deep work sessions automatically. The study day resets at 5 AM IST.
- **Global Leaderboards**: Track your total study duration, maintain daily streaks, and view global rankings.
- **Task & D-Day Tracking**: Organize daily to-dos and set countdowns for upcoming deadlines or exams.
- **White Noise Library**: Built-in ambient audio to help you stay focused.
- **YouTube Picture-in-Picture**: Watch lectures or ambient streams directly in the app without switching tabs.
- **Configurable Environment**: Modify UI themes, timers, sound cues, and privacy controls to fit your workflow.

---

## Architecture

Curtus uses a decoupled architecture:

- The **Next.js app** serves pages and the REST API. It owns every write: rooms, membership, the study timer.
- A standalone **Socket.IO server** handles who is in a room, camera slots, microphones and chat. The app tells it about changes through a signed endpoint (`POST /internal/events`), so everyone sees them immediately.
- **LiveKit Cloud** carries video and voice. The app issues short-lived tokens that only allow publishing a camera and a microphone.

```mermaid
graph TD
    Client["Web Client (Next.js and React)"]

    subgraph Frontend ["Next.js on Vercel"]
        NextApp["App Router and REST API"]
        Auth["Better-Auth"]
        NextApp <--> Auth
    end

    subgraph Realtime ["Socket.IO server on Render"]
        SocketServer["Room presence, camera slots, mics, chat"]
    end

    LiveKit["LiveKit Cloud (video, voice)"]

    subgraph Infrastructure ["Data and Caching"]
        Postgres[("Neon Postgres")]
        Redis[("Upstash Redis")]
    end

    Client <-->|REST and RSC| NextApp
    Client <-->|WebSocket| SocketServer
    Client <-->|WebRTC video and voice| LiveKit
    NextApp -->|Signed events| SocketServer

    NextApp <--> Postgres
    NextApp <-->|Live timers, leaderboards, rate limits| Redis
    SocketServer <--> Postgres
    SocketServer <-->|Reads live timers, rate limits| Redis
```

Room presence lives in the socket server's memory, so it runs as a single instance. Running several would need a shared adapter.

Code used by both the app and the socket server lives in `shared/`.

---

## Tech Stack

- **Frontend Application**: [Next.js 16](https://nextjs.org/) (App Router), React 19
- **Video and voice**: [LiveKit](https://livekit.io/) (WebRTC SFU)
- **Styling & Components**: [Tailwind CSS v4](https://tailwindcss.com/), Radix UI, Shadcn
- **Animation**: [Framer Motion](https://www.framer.com/motion/), [GSAP](https://gsap.com/)
- **Database Layer**: [Neon Postgres](https://neon.tech/), [Prisma v7 ORM](https://www.prisma.io/)
- **Real-time Server**: [Socket.IO](https://socket.io/) (Node.js) for presence and chat
- **Caching & Rate Limiting**: [Upstash Redis](https://upstash.com/), RateLimit, QStash
- **Observability**: OpenTelemetry, Prometheus, Grafana Cloud (Tempo)

---

## Known Limitations

- **Cameras per room**: Limited to 4 at once by default (`ROOM_CAMERA_LIMIT` on the socket server). LiveKit's free tier is metered by participant minutes, so the app only connects while someone in the room has a camera or mic on.
- **Microphones Intentionally Disabled**: To strictly preserve the quiet, distraction-free "study library" atmosphere, audio transmission (microphones) is permanently disabled. Communication is strictly limited to text chat and visual accountability.

---

## Getting Started

Follow these instructions to set up the project locally for development.

### Prerequisites

- **Node.js**: `v20.x`
- **Package Manager**: npm
- **Postgres Database**: Local instance or hosted (e.g., Neon)
- **Redis**: Local instance or hosted (e.g., Upstash)

### 1. Installation

Clone the repository and install dependencies for both the Next.js application and the Socket.IO server:

```bash
# Install Next.js dependencies
npm ci

# Install socket server dependencies
npm ci --prefix server
```

### 2. Environment Configuration

Copy the example environment file:

```bash
cp .env.example .env
```

**Required configuration:**
- `DATABASE_URL` / `PRISMA_DATABASE_URL`: Postgres connection string.
- `BETTER_AUTH_URL` / `BETTER_AUTH_SECRET`: Authentication credentials.
- `UPSTASH_REDIS_URL` / `UPSTASH_REDIS_TOKEN`: Redis connection parameters.
- `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SOCKET_URL`: Public URIs for the frontend and socket server.
- `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`: from a [LiveKit Cloud](https://cloud.livekit.io/) project. Needed for video and voice only.

*(Note: OAuth keys such as `GOOGLE_CLIENT_ID` are optional but required for social login).*

### 3. Database Initialization

Generate the Prisma client and optionally seed the database:

```bash
# Generate Prisma client
npx prisma generate

# Apply migrations
npx prisma migrate deploy

# Seed initial data
npm run db:seed
```

### 4. Running Development Servers

Curtus requires both the Next.js web server and the Socket.IO server to run concurrently.

**Terminal 1 (Next.js Application):**
```bash
npm run dev
```

**Terminal 2 (Socket.IO Server):**
```bash
npm run dev --prefix server
```

The application will be accessible at `http://localhost:3000`.

---

## Available Scripts

- `npm run dev` — Start the Next.js application in development mode.
- `npm run build` — Create a production build of the Next.js application.
- `npm start` — Run the compiled Next.js application.
- `npm run check` — Execute ESLint and TypeScript type checking.
- `npm test` — Run Vitest unit and integration tests.
- `npm run test:e2e` — Playwright tests of rooms, video, voice, the timer and the phone dashboard. Start both servers first, and point `DATABASE_URL` at a database you don't mind adding test users to. Needs `npx playwright install chromium` once (or set `E2E_BROWSER_CHANNEL=chrome`).
- `npm run format` — Format the codebase using Prettier.

---

## Scheduled Jobs

Set these up as [QStash](https://upstash.com/docs/qstash) schedules that `POST` to the app:

| Endpoint | Schedule | Does |
|---|---|---|
| `/api/jobs/reconcile-sessions` | every 2 minutes (`*/2 * * * *`) | Ends timers whose browser went away |
| `/api/jobs/rebuild-leaderboards` | hourly (`0 * * * *`) | Rebuilds cached leaderboards from the database |

---

## Observability

This repository implements a robust observability pipeline:

- **Structured JSON Logs**: Unified logging across web and socket servers with correlation parameters (`request_id`, `trace_id`, `room_id`).
- **Distributed Tracing**: OpenTelemetry traces exported to Grafana Cloud Tempo.
- **Metrics**: Socket server exposes a Prometheus metrics endpoint via `GET /metrics`.

Refer to `docs/observability.md` and `docs/observability-runbook.md` for complete setup instructions.

---

## Contributing

Contributions are welcome. Please refer to our [Contribution Guidelines](CONTRIBUTING.md) to understand our workflow and expectations before submitting a pull request.

---

## Credits & Acknowledgements

A massive thank you to the **[Yeolpumta (YPT)](https://www.yeolpumta.com/en/)** app. I used YPT extensively during my high school exam days, and it served as a core inspiration for this app.

---

## License

Curtus is licensed under the **AGPL-3.0 License**.

> **Important**: If you run a modified version of this software as a network service, the AGPL generally requires you to make the corresponding source code available to users of that service. Make sure you understand your obligations before deploying a modified build. See the [`LICENSE`](LICENSE) file for more details.
---

Built with ❣️ by @dextertwts/amaan
