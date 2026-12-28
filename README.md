# 🌐 WebConnect

> A real-time collaboration and chat platform built with React 19, Vite, Tailwind CSS v4, Node.js, Express, Socket.io, and MongoDB.

![WebConnect Hero Banner](client/src/assets/hero.png)

---

## ✨ Features

### 💬 Real-Time Messaging & Rooms
- **Public & Private Rooms**: Topic channels, or password-protected private rooms. Access is enforced by the server: entering the password adds you to the room's member list, and leaving or a password change removes it.
- **Instant Messaging**: Low-latency delivery over Socket.io, with acknowledgements, so failed sends show an error instead of disappearing.
- **Direct Messaging (1-on-1 DMs)**: Private conversations with online/offline presence. There is exactly one conversation per pair of users.
- **Message Actions**: Edit (`(edited)` badge) and delete (tombstone) your own messages, plus emoji reactions, pins, threads and personal stars.
- **Typing Indicators**: For rooms and DMs.
- **Message History**: Newest messages first, with "Load older messages" pagination.

### 🎨 Collaborative Whiteboard
- **Multi-User Real-Time Canvas**: Draw together with everyone in the room.
- **Drawing Toolkit**: Pen, Eraser, Line, Rectangle, Circle and Text, with color, opacity and width.
- **Live Cursors**: See where other people are drawing.
- **Undo / Redo**: Synchronized, and you can only undo your own strokes. Only the room creator can clear the board.
- **Late-Joiner Sync**: The server keeps each room's strokes (bounded in size) and replays them to newcomers.
- **Export**: Download the canvas as a PNG.

### 🔍 Discovery, Profiles & Notifications
- **In-Room Message Search**: Case-insensitive literal search (escaped, never interpreted as a pattern), with jump-to-message.
- **Unread Message Badges**: For rooms you're a member of but not viewing, and for DMs.
- **Browser Notifications**: For background tabs and @mentions, where the browser supports the Notification API.
- **User Profiles & Avatars**: Upload a verified image avatar (PNG/JPG/GIF/WebP, ≤ 2 MB), or use gradient initials.
- **File & Media Attachments**: Images, PDFs, documents, archives and voice notes up to 10 MB. They're served privately through signed links that expire.
- **Audio & Video Calls**: 1-on-1 WebRTC calls with screen sharing. TURN is optional, using credentials the server issues.
- **Resilient Connectivity**: MongoDB auto-reconnect, a WebSocket → long-polling fallback, automatic re-authentication, and a connection banner.

### 🔐 Security
WebConnect went through a full security audit and fix cycle. See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for the findings, and [Security model](#-security-model) below for how it works now.

---

## 🛠️ Tech Stack

| Layer | Technology | Description |
|---|---|---|
| **Frontend** | React 19, Vite 8 | SPA with React hooks |
| **Styling** | Tailwind CSS v4 | Utility-first CSS, dark/light/system themes |
| **Client Routing** | React Router v7 | Client-side routing & protected routes |
| **Real-Time** | Socket.io 4 | WebSocket (with polling fallback) events with acknowledgements |
| **HTTP Client** | Axios | In-memory access token, silent refresh on 401 |
| **Backend** | Node.js 22+, Express 4 | REST API + Socket.io server |
| **Database** | MongoDB + Mongoose 9 | Document store; compound indexes for history pages |
| **Authentication** | JWT (HS256) + rotating refresh cookie, bcryptjs | Short access tokens, revocable server-side sessions |
| **File Storage** | Multer + content sniffing, local disk or Supabase Storage | Random names, magic-byte checks, signed expiring URLs |
| **Testing** | Jest, Supertest, Vitest, Playwright | API, socket, unit and real-browser tests |

---

## 📐 Architecture Overview

```mermaid
graph TD
    User([Browser Client]) <-->|REST + httpOnly refresh cookie| Express[Express.js Server]
    User <-->|Socket.io, access token| SocketHandler[Socket.io Engine]
    Express <-->|Mongoose ODM| Mongo[(MongoDB)]
    SocketHandler <-->|State & Persistence| Mongo
    User -->|Signed, expiring /files/:id links| Express
    Express <-->|STORAGE_DRIVER| Files[(Local disk or private Supabase bucket)]
```

---

## 📁 Repository Structure

```
WebConnect/
├── client/                         # React frontend
│   ├── e2e/                        # Playwright end-to-end tests
│   ├── src/
│   │   ├── api/axios.js            # API client: in-memory access token, silent refresh
│   │   ├── components/             # UI (MessageList, ThreadPanel, Whiteboard, VideoCallModal, ...)
│   │   ├── context/                # AuthContext (session restore/logout), ThemeContext
│   │   ├── pages/                  # Login, Register, Lobby, Chat, Profile
│   │   ├── utils/                  # sanitize (markdown + DOMPurify), files, rtc, threads, sounds
│   │   ├── socket.js               # Socket.io client: auth callback, reauth, status
│   │   └── App.jsx                 # Routes & protected guards
│   ├── vercel.json                 # SPA rewrites + CSP and security headers
│   └── package.json
│
├── server/                         # Express + Socket.io backend
│   ├── config/                     # Allowed origins, production config checks
│   ├── controllers/                # auth, room, conversation, file, rtc
│   ├── middleware/                 # protect (sessions), uploads, rate limiters
│   ├── models/                     # User, Session, Room, Message, Conversation, Upload
│   ├── routes/                     # REST endpoints
│   ├── socket/                     # socketHandler, per-user rate limiter, payload sanitizers
│   ├── utils/                      # access checks, tokens/cookies, files, history paging, migrations
│   ├── tests/                      # Jest suites (in-memory MongoDB by default)
│   ├── uploads/                    # Runtime file storage (git-ignored)
│   └── server.js                   # App entry, DB connection manager
│
├── SECURITY_AUDIT.md               # Security findings & fix log
├── docker-compose.yml, render.yaml # Deployment
├── task.md                         # Roadmap & progress tracker
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) 22.12 or newer (24 LTS recommended)
- [MongoDB](https://www.mongodb.com/): a local instance or a MongoDB Atlas URI

### 1. Clone the Repository
```bash
git clone https://github.com/iam-Udaya/WebConnect.git
cd WebConnect
```

### 2. Configure Environment Variables

#### Backend (`server/.env`)
Copy [server/.env.example](server/.env.example) to `server/.env`. The essentials:
```env
PORT=5000
MONGO_URI=mongodb://localhost:27017/webconnect
CLIENT_URL=http://localhost:5173          # exact frontend origin(s), comma-separated
NODE_ENV=development
JWT_SECRET=<48+ random bytes>             # node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
PUBLIC_API_URL=http://localhost:5000      # https:// URL in production (file links are built from it)
TRUST_PROXY=0                             # number of reverse-proxy hops (1 on Render)
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_DAYS=30
```
#### File storage
Uploads go to `server/uploads` by default. To keep them in Supabase Storage instead (needed on hosts whose disk is wiped on restart, such as Render):
```env
STORAGE_DRIVER=supabase
SUPABASE_URL=https://<project-id>.supabase.co   # Project Settings -> API
SUPABASE_SECRET_KEY=sb_secret_...               # the secret key, never the publishable/anon key
SUPABASE_BUCKET=webconnect-uploads              # created private on first start
```
The bucket stays private: browsers never get a Supabase URL. Files are still served by the API through its signed links, with the same access checks and headers. The server refuses to start if the bucket is public. To copy files already in `server/uploads` into the bucket, run `npm run migrate-uploads` once (local files are left in place for you to delete).

Optional settings: `COOKIE_SAMESITE`, `MAX_ROOMS_PER_USER`, `FILE_URL_SECRET`, `STUN_URLS`, `TURN_URLS`, `TURN_SECRET` (or `TURN_USERNAME`/`TURN_CREDENTIAL`) and `RTC_RELAY_ONLY`. The example file documents each one.

In production the server refuses to start with a weak or placeholder `JWT_SECRET`, or without `MONGO_URI`, `CLIENT_URL` or an `https://` `PUBLIC_API_URL`. Check your config with `npm run check-env`.

#### Frontend (`client/.env`)
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

### 3. Install Dependencies & Run

```bash
cd server && npm install && npm run dev     # http://localhost:5000
cd client && npm install && npm run dev     # http://localhost:5173
```

Or run everything with Docker: copy [.env.example](.env.example) to `.env`, fill in the secrets, then run `docker compose up`.

---

## 🧪 Testing

```bash
cd server && npm test          # Jest + Supertest + Socket.io, in-memory MongoDB
cd client && npm test          # Vitest unit/component tests
cd client && npm run test:e2e  # Playwright (needs the API on :5000; starts Vite itself)
```

- Server tests **never** use `MONGO_URI`. To run them against a real server, set `TEST_MONGO_URI` explicitly, for example `TEST_MONGO_URI=mongodb://127.0.0.1:27017 npm test`. Each run then gets a throwaway database that is dropped afterwards. The helper refuses a URI equal to `MONGO_URI`, one that looks like production, or a remote `mongodb+srv` cluster.
- `server/tests/authz-matrix.test.js` is the access-denied matrix. It runs every route and socket event without credentials, with forged credentials, and as the wrong user. Add a row whenever you add an endpoint.
- CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs `npm audit --omit=dev --audit-level=high`, lint, build, all unit and API tests, and the Playwright flows against a MongoDB service.

---

## 🔐 Security model

| Area | How it works |
|---|---|
| **Sessions** | Login creates a server-side session. The browser gets a 15-minute access token, kept in memory only and never in `localStorage`, plus a refresh token in an `httpOnly` cookie scoped to `/api/auth`. The refresh token rotates on every use, and replaying an old one revokes the session. Logout revokes the session and disconnects its sockets. "Sign out of all devices" also bumps `tokenVersion`. |
| **CSRF** | Cookie endpoints (`/register`, `/login`, `/refresh`, `/logout`, `/logout-all`) reject requests whose `Origin` isn't in `CLIENT_URL`. The cookie is `SameSite=Strict` when the frontend and API share a hostname; otherwise it's `None; Secure; Partitioned`. |
| **Authorization** | Every room read or write checks server-side membership (`utils/access.js`). Message actions check the author. Room settings, deletion and whiteboard clear are creator-only. Outsiders get `403`/`404` and never learn content. |
| **Sockets** | Authenticated at the handshake, renewed with `reauth` and dropped when the token expires or the session ends. Every event goes through a per-user rate limiter and payload validation, and connections are capped per user. |
| **Files** | Content is verified by magic bytes, stored under random names, size- and quota-limited, and served only through HMAC-signed links that expire after 6 hours, issued to people who can see the message. Anything other than images and audio is forced to download. |
| **Input** | Strict validators for usernames, emails, passwords (8–72 bytes, never trimmed), room names (case-insensitive unique, no invisible or bidi characters) and emoji. Regex input is escaped and Mongo operators are stripped. JSON bodies are capped at 100 KB. |
| **Headers** | Helmet on the API, and a CSP plus `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` on the frontend (`vercel.json` / `render.yaml`). |
| **Privacy** | Emails are never listed and who starred a message is never sent. Read receipts show only to people in the room or DM. |

Known limitations, with fixes planned in [task.md](task.md):
- With `STORAGE_DRIVER=local`, uploads live on the server's disk, which is wiped on restart on Render's free tier. Use `STORAGE_DRIVER=supabase` there.
- Presence, rate limits, whiteboard and call state are in memory, so running more than one server needs Redis.

---

## 📡 REST API Reference

All endpoints are under `/api`. ✅ means a `Bearer` access token is required. 🍪 means the endpoint uses the refresh cookie and checks the request's `Origin`.

### Auth (`/api/auth`)
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `POST` | `/register` | 🍪 | Create an account; returns `accessToken` and sets the refresh cookie |
| `POST` | `/login` | 🍪 | Email or username + password; same response as register |
| `POST` | `/refresh` | 🍪 | Exchange the refresh cookie for a new access token (rotates the cookie) |
| `POST` | `/logout` | 🍪 | Revoke this session and disconnect its sockets |
| `POST` | `/logout-all` | ✅🍪 | Revoke every session of the current user |
| `GET` | `/me` | ✅ | Current user |
| `GET` | `/users` | ✅ | Users for DMs and mentions (no emails) |
| `PUT` | `/profile` | ✅ | Update username or avatar (avatar must be one you uploaded) |
| `POST` | `/avatar` | ✅ | Upload an avatar image (verified image, ≤ 2 MB) |

### Rooms & Messages (`/api/rooms`)
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `GET` | `/` | ✅ | List rooms, with `hasAccess` and `memberCount` |
| `POST` | `/` | ✅ | Create a room (private rooms need an 8+ character password) |
| `PUT` | `/:id` | ✅ | Edit a room (creator only; a password change removes members) |
| `DELETE` | `/:id` | ✅ | Delete a room, its messages and files (creator only) |
| `POST` | `/:id/verify` | ✅ | Enter a private room's password (rate-limited) |
| `POST` | `/:id/leave` | ✅ | Leave a room |
| `GET` | `/:id/members` | ✅ | Members with roles (members only) |
| `GET` | `/:id/pinned` | ✅ | Pinned messages (members only) |
| `GET` | `/:id/messages?before=<id>&limit=<n>` | ✅ | History page, newest first (default 50, max 100; members only) |
| `GET` | `/:id/messages/search?q=` | ✅ | Search the room (members only) |
| `GET` | `/messages/starred` | ✅ | Your starred messages (only rooms you can still access) |
| `GET` | `/messages/:messageId/replies` | ✅ | A thread (if you can see the parent) |
| `PUT` | `/messages/:messageId` | ✅ | Edit your message |
| `DELETE` | `/messages/:messageId` | ✅ | Delete your message (and its file) |
| `POST` | `/messages/:messageId/react` | ✅ | Toggle an emoji reaction |
| `POST` | `/messages/:messageId/star` | ✅ | Toggle your star |
| `POST` | `/upload` | ✅ | Upload an attachment and get back an `uploadId` to send with a message |

### Direct Messages, Files & Calls
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `GET` | `/api/conversations/:userId/messages?before=&limit=` | ✅ | DM history page: `{ conversationId, messages, hasMore }` |
| `GET` | `/api/files/:uploadId/url` | ✅ | Fresh signed link for an attachment you can see |
| `GET` | `/files/:uploadId?exp=&sig=` | signed link | Serve an attachment |
| `GET` | `/uploads/:avatarName` | ❌ | Serve an avatar image |
| `GET` | `/api/rtc/ice-servers` | ✅ | STUN/TURN config for calls (short-lived TURN credentials) |
| `GET` | `/api/health` | ❌ | Uptime and database status |

---

## ⚡ Socket.io Event Specification

Connect with `auth: { token: <accessToken> }`. Every client event accepts an optional acknowledgement callback, which is answered with `{ ok: true, ... }` or `{ ok: false, error }`. Without a callback, a failure arrives as an `error` event. Too many events in a short time produce `rate_limited`, and sustained floods disconnect the socket.

### Session
- `reauth` (`{ token }`): hand a refreshed access token to a live socket
- Server → client: `auth_expired` (refresh and reconnect), `session_ended` (`{ reason }`, logged out or revoked)

### Rooms & Messaging
- `join_room` (`{ roomId }`) and `leave_room`. Private rooms need membership; a refusal emits `room_access_denied`.
- `send_message` (`{ roomId, content?, uploadId?, parentMessageId? }`). The ack returns `{ messageId }`.
- `send_direct_message` (`{ recipientId, content?, uploadId?, parentMessageId? }`)
- `edit_message`, `delete_message` (author only); `react_message`, `pin_message`
- `mark_messages_read` (`{ messageIds, roomId }` or `{ messageIds, recipientId }`)
- `typing` / `stop_typing` (`{ roomId }`), `typing_dm` / `stop_typing_dm` (`{ recipientId }`)
- Server → client:
  - Messages and status: `receive_message`, `receive_direct_message`, `message_reply_added`, `message_updated`, `message_deleted`, `message_reacted`, `message_pinned`, `messages_read`, `room_users`.
  - Activity in rooms you aren't viewing: `room_activity`.
  - Access changes: `room_access_revoked` (`left`, `password_changed` or `deleted`) and `room_removed`.

### Collaborative Whiteboard (room members)
- `whiteboard_draw` / `whiteboard_redo` (`{ roomId, stroke }`). Stroke ids must start with your user id, and the server rebuilds every stroke.
- `whiteboard_undo` (`{ roomId, odStrokeId }`), for your own strokes only
- `whiteboard_cursor` (`{ roomId, cursor }`)
- `whiteboard_state_request` → `whiteboard_state_sync`
- `whiteboard_clear` (`{ roomId }`), room creator only

### Calls (WebRTC signaling)
- `call_user` (`{ recipientId, offer, callType }`) → `incoming_call` for the callee, or `call_rejected` with `{ reason: 'busy' }` if they're already in a call
- `call_answer`, `call_ice_candidate`, `call_reject` and `call_end` are relayed only between the two participants of an active call. A call ends automatically if one side disconnects or the ring goes unanswered for 60 s.

---

## 📄 License
This project is licensed under the MIT License.
