# WebConnect — Comprehensive Task Roadmap

## ✅ Completed (MVP + Tier 1 Features Built)

- [x] **JWT Authentication & Authorization**
  - [x] Register new user (`POST /api/auth/register`) with bcrypt hashing
  - [x] Login (`POST /api/auth/login`): 15-min access token + rotating httpOnly refresh cookie (server-side sessions)
  - [x] Protected routes middleware (`protect`)
  - [x] Current user endpoint (`GET /api/auth/me`) & user list (`GET /api/auth/users`)
  - [x] Frontend `AuthContext`: session restored from the refresh cookie (nothing in localStorage); logout revokes the session server-side; "sign out of all devices"
- [x] **Chat Rooms Management**
  - [x] Create room with name, description, and optional password
  - [x] Browse and list all rooms (`GET /api/rooms`)
  - [x] Private password-protected rooms with verification (`POST /api/rooms/:id/verify`)
  - [x] Server-side room membership (`Room.members`), enforced on every REST route and socket event
- [x] **Real-Time Room Messaging (Socket.io)**
  - [x] Join room (`join_room`), leave room (`leave_room`)
  - [x] Real-time message broadcast (`send_message`, `receive_message`)
  - [x] Message history persistence in MongoDB (`GET /api/rooms/:id/messages`, newest first, `?before=` pagination)
  - [x] Typing indicators in rooms (`user_typing`, `user_stop_typing`)
  - [x] Real-time online users counter per room (`room_users`)
- [x] **Direct Messages (1-on-1 DMs)**
  - [x] 1-on-1 private messaging via user-specific socket rooms
  - [x] Conversation model & history endpoint (`GET /api/conversations/:userId/messages`)
  - [x] Dedicated DM typing indicators (`user_typing_dm`, `user_stop_typing_dm`)
  - [x] Online/offline indicator dots in DM sidebar
- [x] **Message Actions**
  - [x] Message editing with `(edited)` label (`PUT /api/rooms/messages/:id`)
  - [x] Message soft-deletion with tombstone ("This message was deleted")
  - [x] Emoji reactions with toggle support (add/remove emoji per user)
- [x] **File Attachments**
  - [x] Multer storage with magic-byte verification, random names and per-user quotas
  - [x] File upload endpoint (`POST /api/rooms/upload`) with 10MB limit
  - [x] Image preview in chat and document download cards, served via signed expiring `/files/:id` links
- [x] **User Profiles & Avatars**
  - [x] User schema avatar field
  - [x] Avatar upload endpoint (`POST /api/auth/avatar`) with image type validation
  - [x] Profile update endpoint (`PUT /api/auth/profile`)
  - [x] `ProfilePage.jsx` for editing username and uploading avatar
  - [x] Reusable `Avatar.jsx` with initials fallback & gradient styling
  - [x] Avatars in message bubbles, DM sidebar, room lists, and navbar
- [x] **In-Room Message Search**
  - [x] Case-insensitive literal search (escaped regex; a `$text` index exists but is not used by search yet)
  - [x] Search endpoint (`GET /api/rooms/:id/messages/search?q=`)
  - [x] `SearchPanel.jsx` modal with 300ms debounced search
  - [x] Highlighted search keyword matches and jump-to-message
- [x] **Unread Badges & Notifications**
  - [x] In-app unread count tracking per room and per DM in `ChatPage.jsx`
  - [x] Badge counters with pulsating red styling in `RoomList.jsx`
  - [x] HTML5 Notification API browser push alerts for background tabs
- [x] **Collaborative Whiteboard**
  - [x] Multi-tool canvas: Pen, Eraser, Line, Rectangle, Circle, Text
  - [x] Color palette picker and stroke width slider
  - [x] Real-time multi-user cursor position broadcasting (`whiteboard_cursor`)
  - [x] Undo / Redo stack with synchronized room broadcast
  - [x] Server-side stroke memory (`roomWhiteboardStates`) with late-joiner sync
  - [x] Clear whiteboard and download canvas as PNG image

---

## 📌 Pending Tasks

### 🚀 Tier 1 — Immediate Polish & Developer Experience

- [x] **Database Connectivity & Fallback**
  - [x] Resilient MongoDB connection manager with auto-reconnect retry loop in `server/server.js`
  - [x] Local MongoDB fallback when remote URI is unreachable (development only; disabled in production)
  - [x] System health endpoint (`GET /api/health`) reporting live connection and uptime status
  - [x] Graceful 503 response middleware for DB-dependent routes when disconnected
  - [x] Universal frontend `ConnectionBanner` alerting user of network/database status with manual retry trigger
  - [x] Configure active MongoDB Atlas URI in `server/.env`
- [x] **Root README & Project Documentation**
  - [x] Comprehensive root `README.md` (Features overview, tech stack, architecture)
  - [x] Setup and installation instructions (frontend, backend, environment variables)
  - [x] REST API documentation table & Socket.io event specification table
  - [ ] Screenshots and feature GIFs showcasing Chat, DMs, and Whiteboard (can be added once live demo is recorded)

---

### ⚡ Tier 2 — Production Readiness, Security & Mobile

- [x] **Security Hardening**
  - [x] Rate limiting on auth routes and general API (`express-rate-limit` with 30 attempts/15m on `/api/auth/*`)
  - [x] HTTP security headers with `helmet` (configured with `crossOriginResourcePolicy`)
  - [x] Strict file upload validation (extension whitelist + magic-byte sniffing: JPEG, PNG, WEBP, GIF, PDF, TXT, DOCX, XLSX, ZIP and audio WEBM/OGG/WAV/MP3/M4A/AAC)
  - [x] NoSQL query injection prevention (`express-mongo-sanitize` stripping `$` and `.`)
  - [x] Client-side XSS sanitization (`DOMPurify`) and safe auto-linking in `sanitize.js`
  - [x] CORS origin whitelist lockdown with production URL support
- [x] **Responsive Mobile & Tablet UX**
  - [x] Collapsible slide-over drawer for `RoomList` sidebar on small screens (<768px) with backdrop
  - [x] Mobile hamburger toggle button in `Navbar`
  - [x] Auto-close drawer on room or user selection
  - [x] Responsive compact Whiteboard toolbar and touch-friendly drawing controls
- [x] **Production Deployment & DevOps**
  - [x] Frontend deployment config (`client/vercel.json` SPA rewrites + CSP and security headers)
  - [x] Backend deployment config (`render.yaml` blueprint + `server/Dockerfile`)
  - [x] Docker Compose setup (`docker-compose.yml`) for running MongoDB, Server, and Client with one command
  - [x] Production environment variable audit and validation script (`npm run check-env` via `scripts/validate-env.js`)

---

### 🎯 Tier 3 — Advanced Messaging & Engagement (Stand Out Features)

- [x] **Read Receipts ("Seen by")**
  - [x] Schema update: `readBy: [{ user: ObjectId, readAt: Date }]` on `Message`
  - [x] Socket event `mark_messages_read` and broadcast `messages_read` with population
  - [x] UI "Seen by [User]" tooltip and double-check read indicators (`✓` sent / `✓✓` seen in sky blue)
- [x] **Voice Messages (Audio Clips)**
  - [x] Browser `MediaRecorder` audio recording in `MessageInput.jsx` with microphone access
  - [x] Recording state UI with live duration timer, cancel, and stop & send controls
  - [x] Custom `AudioPlayer.jsx` component with play/pause, seekable progress slider, timestamp formatting, and 1x/1.5x/2x speed controls
- [x] **Thread Replies (Slack-Style Discussions)**
  - [x] Schema support for parent message (`parentMessage: ObjectId`) and `replyCount`
  - [x] "Reply in Thread" action on message hover
  - [x] Slide-out Thread Panel showing original message and nested replies
  - [x] Thread reply counter pill on parent message in the main chat feed
- [x] **Rich Text & Markdown Formatting**
  - [x] Markdown parser for **bold**, *italics*, `inline code`, blockquotes, and lists
  - [x] Code block syntax highlighting with copy-to-clipboard button
  - [x] Auto-link URLs with clickable preview metadata
- [x] **User Mentions (@username)**
  - [x] Type `@` trigger popup with filtered list of room members
  - [x] Highlighted badge styling for mentioned usernames in message bubbles
  - [x] Priority notification and distinct chime when current user is mentioned
- [x] **Pinned & Starred Messages**
  - [x] Pin messages in rooms (pinned messages bar at top of chat)
  - [x] Star / bookmark messages for personal quick-reference list
- [x] **Expanded Emoji Reactions**
  - [x] Full emoji picker popover (searchable emoji picker modal)
  - [x] Reaction user list popover showing exactly who reacted with each emoji
- [x] **Room Administration & Management**
  - [x] Edit room details (name, description, change password) for room creators
  - [x] Room members list modal showing roles (Creator, Member)
  - [x] Leave room and Delete room options
- [x] **Audio & Video Calling (WebRTC)**
  - [x] 1-on-1 peer-to-peer audio/video calling using WebRTC
  - [x] Socket signaling for call invitations, answers, and ICE candidates
  - [x] Incoming call modal with Accept / Decline
  - [x] Floating video call window with Mute, Camera toggle, and Screen Share
- [x] **Light / Dark / System Theme Toggle**
  - [x] Theme toggle switch in Navbar (Dark, Light, System)
  - [x] CSS design tokens for light and dark modes
  - [x] Preference persistence in `localStorage` and `prefers-color-scheme` support
- [x] **Quality of Life & UX Polish**
  - [x] Drag-and-drop file upload overlay onto chat area
  - [x] Paste image directly from clipboard (`Ctrl+V`) into message input
  - [x] Audio sound effects toggle (sent chime, received message sound)
  - [x] Dynamic relative timestamps ("Just now", "5m ago", "Yesterday")

---

### 🧪 Tier 4 — Testing & Continuous Integration

- [x] **Backend Automated Tests**
  - [x] API integration tests with Jest and Supertest (`/api/auth`, `/api/rooms`, `/api/conversations`)
  - [x] Socket event integration tests
- [x] **Frontend Automated Tests**
  - [x] Unit & component testing with Vitest and React Testing Library
  - [x] End-to-end tests with Playwright (Register → Room → Message → Signed image → Two-user whiteboard; session reload/unread badge/logout)
- [x] **CI/CD Pipeline**
  - [x] GitHub Actions workflow: dependency audit, lint, build, API/socket/unit tests, and Playwright E2E against a MongoDB service

---

### 🔥 Tier 5 — Infrastructure, Redis & Production Scale

- [ ] **Redis Integration (Docker & Cloud)**
  - [ ] Add `redis:7-alpine` service and `redis-data` volume to `docker-compose.yml` (`REDIS_URL`)
  - [ ] Wire `@socket.io/redis-adapter` with `ioredis` in `server/server.js` for multi-instance Socket.io scaling
  - [ ] Migrate in-memory `roomUsers` presence tracking to Redis Sets/Hashes with TTL
  - [ ] Persist live `roomWhiteboardStates` strokes in Redis Lists across server restarts
  - [ ] Back `express-rate-limit` with `rate-limit-redis` and cache hot queries (`GET /api/rooms`)
  - [ ] Add BullMQ background job queue for async link previews and notifications
- [ ] **Database & Media Storage Scaling**
  - [x] Add MongoDB compound indexes (`{ room, parentMessage, _id: -1 }`, `{ conversation, parentMessage, _id: -1 }`)
  - [x] Replace `.limit(100)` message loading with cursor-based pagination ("Load older messages")
  - [x] Move uploads to object storage: `STORAGE_DRIVER=supabase` keeps them in a private Supabase Storage bucket, still served through the API's signed links; `npm run migrate-uploads` copies existing files
- [ ] **WebRTC & Production Deployment**
  - [x] TURN support via server-minted, expiring credentials (`GET /api/rtc/ice-servers`); set `TURN_URLS` + `TURN_SECRET` to enable
  - [ ] Provision an actual TURN server (coturn / managed provider)
  - [ ] Deploy frontend to Vercel (`client/vercel.json`) and backend to Render/Railway with HTTPS
  - [ ] Provision managed MongoDB Atlas, Upstash Redis, and the Supabase project in production environment variables

---

### 🛡️ Tier 6 — Security Audit & Hardening (see `SECURITY_AUDIT.md`)

- [x] **Phase 1, stop the leaks**: server-enforced private rooms, message-level authorization, no regex injection, no emails in the user list, crash-proof socket handlers, patched dependencies, safe Docker/compose defaults
- [x] **Phase 2, abuse resistance**: server-issued upload ids, private signed and expiring file links, content sniffing, upload quotas and cleanup, socket rate limits and connection caps, bounded whiteboard, validated WebRTC payloads, proxy-aware config
- [x] **Phase 3, correctness and hardening**: revocable short-lived sessions with a rotating refresh cookie, paginated history, thread fixes, unread badges, read-receipt loop fix, acknowledgements, one DM per pair, server-side call state, room-name rules, starred privacy, CSP, safe test DB defaults
- [x] **Phase 4, keep it fixed**: access-denied matrix (`server/tests/authz-matrix.test.js`) covering every route and socket event; `npm audit --audit-level=high`, E2E and least-privilege token in CI; Node 24 LTS; docs updated
- [x] Move uploads to object storage (private Supabase bucket, server stays the gatekeeper)
- [ ] Redis adapter + shared state before running more than one server instance
- [ ] Tighten the CSP `connect-src`/`img-src` to the real API origin once it is fixed

