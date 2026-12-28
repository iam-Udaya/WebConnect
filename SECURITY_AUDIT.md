# WebConnect: Security & Quality Audit

**Date:** 2026-12-28
**Scope:** whole repository: `server/` (Express, Socket.io, Mongoose), `client/` (React 19, Vite), Docker/Render/Vercel config, CI, tests.
**Method:** I read every backend file and every frontend component, then ran an exploit script against a running copy of the server (a throwaway local MongoDB database that was dropped afterwards). Findings marked **✅ Proven** were exploited live. The rest come from reading the code.

---

## Summary

| Severity | Count | Theme |
|---|---|---|
| 🔴 Critical | 4 | One-line server crash, private rooms are not private, regex injection in auth, vulnerable dependencies |
| 🟠 High | 9 | Missing authorization on socket events and REST, data leaks, DoS, spoofed attachments |
| 🟡 Medium | 12 | Upload validation, session handling, proxy/HTTPS misconfiguration, input validation |
| 🔵 Low | 8 | Information leakage, hardening, inconsistencies |
| 🐞 Functional bugs | 11 | Message history, threads, unread badges, read receipts, notifications |

**The root cause behind most of these:** the server trusts every authenticated socket. Socket handlers check *who* you are (JWT), but almost none check *whether you're allowed* to touch that room or message. Fixing that one pattern (see [Fix pattern A](#fix-pattern-a-central-authorization-helpers)) closes about 10 findings at once.

### Exploit run results

```
VULNERABLE | C1 private room read via REST        | status 200, 1 msgs leaked
VULNERABLE | C1 private room join+post via socket | owner received attacker message in password room
VULNERABLE | C1 private room search               | 1 results
VULNERABLE | H email harvesting /auth/users       | ["owner@victim.test"]
VULNERABLE | C2 regex injection login             | login as '.*' -> status 200 user=attacker
VULNERABLE | C2 username with regex chars locked  | login 'a+b' -> 401
not repro  | C2 ReDoS search                      | (a+)+$ took 380ms (Mongo's regex engine absorbed it)
VULNERABLE | H read other users DM via /replies   | got: private DM: my password is 1234
VULNERABLE | H tamper other users DM (pin/react)  | isPinned=true, reaction len=5000
VULNERABLE | M edit after delete                  | isDeleted=true content=resurrected
VULNERABLE | H spoofed attachment URL             | fileUrl accepted: https://evil.example/invoice.pdf.exe
VULNERABLE | M avatar accepts non-image           | status 200 .../uploads/avatar-....pdf
VULNERABLE | M arbitrary avatar URL (IP tracking) | https://tracker.example/pixel.gif
VULNERABLE | M content not verified (magic bytes) | uploaded HTML as png: 200
VULNERABLE | H whiteboard unbounded state         | server stored 15000-point stroke for non-existent room
VULNERABLE | H no socket rate limiting            | 300/300 spam messages persisted in 2.5s
VULNERABLE | Bug history returns OLDEST 100       | last message returned: "spam 60" (newest is "spam 299")
VULNERABLE | M no token revocation on logout      | token remains valid until expiry
VULNERABLE | L internal error leakage             | 500 Cast to ObjectId failed for value "notanid" ...
VULNERABLE | M thread parent not validated        | DM replyCount=1 (bumped from a different room)
```

---

## 🔴 Critical

### C0. Any logged-in user can crash the whole server with one event ✅ Proven · ✅ Fixed (Phase 1)
**Where:** every handler in [server/socket/socketHandler.js](server/socket/socketHandler.js) (before the fix)

Handlers destructured their payload in the signature (`async ({ roomId }) => …`), outside their `try` block. `socket.emit('typing')` with no payload threw `Cannot destructure property 'roomId' of undefined`. In async handlers that became an unhandled rejection, which **terminates Node**, taking the server down for every user. Found while working on Phase 1.

**Fix applied:** every event goes through one `on()` wrapper that turns a missing or non-object payload into `{}` and catches every sync and async error. The `security.test.js` C0 tests send no payload, `null`, a string and operator objects to 15 events, then assert the server is still up.

### C1. Private rooms are only protected in the browser ✅ Proven
**Where:** [client/src/pages/LobbyPage.jsx:51-88](client/src/pages/LobbyPage.jsx#L51-L88), [client/src/components/RoomList.jsx:52-74](client/src/components/RoomList.jsx#L52-L74), [server/controllers/roomController.js:84](server/controllers/roomController.js#L84), [server/socket/socketHandler.js:45](server/socket/socketHandler.js#L45), [:116](server/socket/socketHandler.js#L116)

**What's wrong:** "Unlocking" a private room only writes the room ID into `sessionStorage`. `POST /rooms/:id/verify` returns `{success:true}` but the server **remembers nothing**. None of these check the password or membership:
- `GET /api/rooms/:id/messages`
- `GET /api/rooms/:id/messages/search`
- `GET /api/rooms/:id/pinned`
- `GET /api/rooms/:id/members`
- socket `join_room`, `send_message`, `typing`, `whiteboard_*`

Any logged-in user can read, search and post in every private room just by knowing its ID, and `GET /api/rooms` hands out every ID.

**Fix:**
1. Add `members: [ObjectId]` to the `Room` schema. Push the creator on create, and push the user on a successful `/verify`.
2. Write `assertRoomAccess(userId, roomId)`: public room → allow; private → `room.members` must include the user.
3. Call it in every room REST endpoint **and** in `join_room`. Every other room socket event should require `socket.rooms.has(roomId)`, meaning the socket really joined through the checked path.
4. Rate-limit `/verify` hard (5 per 15 min per user+room) and raise the minimum room password from 3 to 8 characters.
5. Keep `sessionStorage` only as a UI hint.

### C2. Regex injection in register, login and profile ✅ Proven
**Where:** [server/controllers/authController.js:39](server/controllers/authController.js#L39), [:82](server/controllers/authController.js#L82), [:152](server/controllers/authController.js#L152), [server/controllers/roomController.js:236](server/controllers/roomController.js#L236)

**What's wrong:** User input goes straight into `new RegExp(`^${input}$`, 'i')` and `$regex: query`. `express-mongo-sanitize` only strips `$` and `.` from **keys**, not from string values.
- Logging in with the username `.*` matches whichever account Mongo returns first. In the exploit run this let an attacker try passwords against an account without knowing its name.
- A legitimate user named `a+b` **can never log in**, because `^a+b$` doesn't match `"a+b"`.
- Registering `.*` or `a.c` reports "taken" for usernames that aren't. `a.c` blocks `abc`.
- Search accepts arbitrary regex. Mongo's engine survived `(a+)+$` in my test, but unanchored, case-insensitive, unindexed regex over every message is a cheap way to burn database CPU.

**Fix:**
- Store a normalized `usernameLower` field with a unique index and query it with exact equality. That removes the regex entirely.
- If you keep regex anywhere, escape it first: `s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`.
- For search, use the `$text` index that already exists (`messageSchema.index({ content: 'text' })`), or escaped regex with a length cap (≤ 64 chars).
- Restrict usernames to `/^[a-zA-Z0-9_.-]{3,32}$/`. That also matches what the mention parser expects.

### C3. Known-vulnerable dependencies
`npm audit --omit=dev` reports **server: 11 (3 critical, 5 high)** and **client: 7 (6 high)**.

| Side | Package | Severity | Note |
|---|---|---|---|
| server | `mongodb` driver (through mongoose) | critical | |
| server | `qs` | critical | Express query parser |
| server | `body-parser`, `proxy-addr`, `engine.io`, `ws` | high | `ws`: memory-exhaustion DoS through pong |
| client | `dompurify` ≤ 3.4.18 | high | **This is your XSS defence.** Update it first. |
| client | `axios`, `follow-redirects`, `react-router`, `ws` | high | |

**Fix:** run `npm audit fix` in both folders, re-run the tests, and add `npm audit --audit-level=high --omit=dev` as a CI step so it can't silently regress.

---

## 🟠 High

### H1. Anyone can read any thread or DM by message ID ✅ Proven
**Where:** [server/controllers/roomController.js:251](server/controllers/roomController.js#L251) (`GET /rooms/messages/:messageId/replies`)

It returns the parent message and every reply without checking that you belong to that room or conversation. In the exploit run, an unrelated user read `"private DM: my password is 1234"`.
**Fix:** load the parent, then run the room access check from C1 if `parent.room`, or require `[sender, recipient]` to include `req.user._id` if it's a DM.

### H2. Socket actions work on other people's messages ✅ Proven
**Where:** [socketHandler.js:273](server/socket/socketHandler.js#L273) `react_message`, [:311](server/socket/socketHandler.js#L311) `pin_message`, [:337](server/socket/socketHandler.js#L337) `mark_messages_read`, plus REST `POST /rooms/messages/:id/react` and `/star`

- **Pin:** any user can pin or unpin any message, including DMs between two other people. Pins should usually be limited to room members, or to the creator or moderators.
- **React:** any user can react to any message. The `emoji` is an unvalidated string, so I stored a 5,000-character "emoji". Because reactions and users are unbounded, an attacker can grow one document towards Mongo's 16 MB limit and break that message for everyone.
- **mark_messages_read:** fakes read receipts on any message ID and sends `messages_read` to any `roomId` or `recipientId` you name.
- **star:** lets you bookmark DMs you aren't part of. `GET /messages/starred` then returns their contents.

**Fix:** use `canAccessMessage(user, message)` (Fix pattern A) everywhere. Validate `emoji` against an allow-list or cap it at 1–2 grapheme clusters / 16 bytes. Cap reactions at about 50 distinct per message.

### H3. Every user's email address is exposed ✅ Proven
**Where:** [server/controllers/authController.js:125](server/controllers/authController.js#L125)

`GET /api/auth/users` returns `username email avatar createdAt` for **every** registered user to any logged-in user. That's free email harvesting for spam or phishing.
**Fix:** drop `email` from the select. Return emails only for `/me`.

### H4. Attachment URLs are trusted from the client ✅ Proven · ✅ Fixed (Phase 2)
**Where:** [socketHandler.js:116](server/socket/socketHandler.js#L116) (`send_message`) and `send_direct_message`

`fileUrl`, `fileName` and `fileType` come straight from the socket payload. I sent `fileUrl: https://evil.example/invoice.pdf.exe` with `fileName: invoice.pdf` and it rendered as a normal PDF download card. If `fileType` says image, the client loads it as an `<img>`, so an attacker can fetch a tracking pixel from every viewer and learn their IP. (React 19 blocks `javascript:` URLs, so this isn't XSS. It is phishing and tracking.)
**Fix:** make `/upload` return an opaque upload ID that the server records (`Upload {_id, owner, path, mime, size}`). `send_message` takes only `uploadId`, and the server fills in URL, name and type from its own record. At minimum, reject any `fileUrl` that doesn't start with your own `/uploads/` origin.

### H5. No rate limit on socket events ✅ Proven · ✅ Fixed (Phase 2)
**Where:** [server/socket/socketHandler.js](server/socket/socketHandler.js) (all events)

`express-rate-limit` only covers HTTP. Over the socket I sent **300 messages in 2.5 s and all 300 were saved**. The same works for `typing`, `react_message`, `whiteboard_draw` and `call_user` (which rings someone else's phone or browser in a loop).
**Fix:** use a per-socket token bucket (for example `rate-limiter-flexible`, memory backend now and Redis later). Suggested budgets: messages 5/s burst 10; typing 2/s; whiteboard 60/s; calls 3/min. Disconnect repeat offenders.

### H6. Whiteboard: unbounded memory, no checks, anyone can wipe it ✅ Proven · ✅ Fixed (Phase 2)
**Where:** [socketHandler.js:376-430](server/socket/socketHandler.js#L376-L430)

- Strokes are stored for **any** `roomId` string, including rooms that don't exist and rooms you never joined. I stored a 15,000-point stroke for `"not-even-a-room"`. It only gets cleaned up when someone leaves a real room, so junk room IDs leak memory forever. That's an easy out-of-memory crash.
- The stroke object isn't validated (`type`, `points.length`, `size`, `color`, `text`). Other clients render whatever arrives: a huge `size`, millions of points, or giant `text` will freeze every viewer's tab.
- `whiteboard_clear` and `whiteboard_undo` work for anyone on anyone's strokes. Undo takes any stroke ID.
- One oversized payload (over 1 MB, Socket.io's `maxHttpBufferSize` default) silently disconnects the sender. That was the first crash in my run.

**Fix:** require `socket.rooms.has(roomId)`. Validate the stroke shape (points ≤ 5,000, size 1–50, color matches `^#[0-9a-f]{6}$`, text ≤ 200 chars). Cap strokes per room (e.g. 5,000) and total bytes. Store `ownerId` on each stroke and let undo remove only your own. Limit clear to the room creator, or make it a confirmed vote.

### H7. Socket payloads are never validated or sanitized · ✅ Fixed (Phase 2)
`mongoSanitize()` only runs on HTTP `req.body/query/params`. Socket handlers pass raw payloads into Mongoose:
- `content` that isn't a string: `content?.trim` throws (caught, but the handler fails silently).
- `roomId`, `recipientId` or `messageId` as objects: CastErrors now, and a real injection risk later if someone writes `Model.find({ field: payload })`.
- `send_message` with `roomId` set to **another user's ID**: the server emits `receive_message` into that user's personal DM room. `typing` and `whiteboard_*` with a user ID as `roomId` do the same. That's message and typing spoofing into someone's private channel.

**Fix:** validate every event with a schema (`zod` or `joi`): IDs must match `mongoose.isValidObjectId`, strings are length-capped, and unknown keys are rejected. Turn on `mongoose.set('sanitizeFilter', true)` as defence in depth.

### H8. Uploaded files are public, permanent and never cleaned up · ✅ Fixed (Phase 2)
**Where:** [server/server.js:141](server/server.js#L141), [server/middleware/uploadMiddleware.js](server/middleware/uploadMiddleware.js)

- `/uploads/*` is served without authentication. A DM attachment or a private-room file is readable by anyone, logged in or not, who has the URL. The URL is also posted into rooms the attacker can already read (see C1).
- Deleting a message keeps `fileUrl` in the database **and sends it to every client** in `message_deleted` and in history. Only the UI hides it.
- Deleting a room deletes the message rows but leaves the files on disk.
- There's no per-user quota. At 300 requests per 15 min × 10 MB, one IP can write about **3 GB per 15 minutes** and fill the disk.

**Fix:** serve files through an authenticated route that checks the owning message's access (or use short-lived signed URLs once you move to S3/R2, which is already a Tier 5 item). Clear `fileUrl/fileName/fileType` on delete and unlink the file. Add a per-user daily byte quota.

### H9. Docker image ships `.env`, and the database is exposed with no password
**Where:** [server/Dockerfile](server/Dockerfile), [docker-compose.yml](docker-compose.yml)

- There's **no `.dockerignore`**, so `COPY . .` bakes `server/.env` (with your Atlas `MONGO_URI` and `JWT_SECRET`), `node_modules` and `uploads/` into the image. Anyone you share the image with gets your secrets.
- docker-compose publishes MongoDB on `0.0.0.0:27017` with **no authentication**. On a VPS that's an open database.
- `JWT_SECRET=production_super_secret_jwt_key_change_me` is hardcoded in compose, and `validate-env.js` only rejects the string `CHANGE_ME` (uppercase), so this passes the check.
- The container runs as root.

**Fix:** add `server/.dockerignore` with `.env`, `node_modules`, `uploads`, `tests`, `*.log`. Remove the `ports:` block from mongo (the server reaches it over the compose network) or bind it to `127.0.0.1`, and set `MONGO_INITDB_ROOT_USERNAME/PASSWORD`. Load secrets with `env_file: ./server/.env`. Add `USER node` to the Dockerfile. Make `validate-env.js` reject secrets under 32 chars and any case of `change_me`.

---

## 🟡 Medium

### M1. Editing a deleted message brings it back ✅ Proven · ✅ Fixed (Phase 1)
[socketHandler.js:227](server/socket/socketHandler.js#L227) and REST `updateMessage` don't check `isDeleted`. I deleted a message and then edited it: the content became `"resurrected"` while it was still flagged deleted, so clients show inconsistent state. Reactions and pins on deleted messages are also allowed.
**Fix:** `if (message.isDeleted) return` in edit, react and pin (pin already checks).

### M2. Thread parent isn't validated ✅ Proven · ✅ Fixed (Phase 1)
`parentMessageId` in `send_message` and `send_direct_message` can be **any** message: one in another room or in someone else's DM. I bumped a private DM's `replyCount` from a public room.
**Fix:** load the parent. Require the same `room` (or same `conversation`), and that it isn't itself a reply and isn't deleted.

### M3. Avatar upload accepts non-images; avatar can be any URL ✅ Proven · ✅ Fixed (Phase 2)
- `POST /api/auth/avatar` uses the general upload middleware, so it accepts PDFs, ZIPs and audio. (task.md says "with image type validation", but there isn't any.)
- `PUT /api/auth/profile` accepts any `avatar` string. `https://tracker.example/pixel.gif` was stored and is then loaded by every user who sees this person, which leaks their IPs.

**Fix:** use a dedicated multer instance for avatars (`image/jpeg|png|webp`, ≤ 2 MB). In `updateProfile`, accept an avatar only if it's a URL your server issued.

### M4. File type is checked by name, not by content ✅ Proven · ✅ Fixed (Phase 2)
`fileFilter` trusts the client's `mimetype` and the extension. HTML uploaded as `a.png` with `image/png` was accepted. Helmet's `nosniff` stops the browser from running it as HTML today, but that's one header change away from stored XSS on your API origin.
**Fix:** check magic bytes with `file-type` after upload and delete mismatches. Serve uploads with `Content-Disposition: attachment` for anything that isn't an image or audio file. Ideally serve them from a separate domain.

### M5. Sessions: 7-day tokens in localStorage, no revocation ✅ Proven · ✅ Fixed (Phase 3)
- Logout only deletes the token on the client. A stolen token keeps working for 7 days, and there's no server-side way to kill it.
- The token lives in `localStorage`, so any XSS means account takeover. There's no CSP to limit the damage (L1).
- The socket authenticates **only at handshake**. A user who is deleted, or whose token expires, keeps a live socket. `socket.currentUser` is a snapshot, so a username change isn't reflected until reconnect and old messages are attributed to the old name in live payloads.
- Password change and reset don't exist. If they're added later, they need to invalidate tokens.

**Fix:** use short access tokens (15 min) plus an httpOnly, SameSite=strict refresh cookie, and add `tokenVersion` on `User` (bump it on logout or password change and check it in `protect` and the socket middleware). On the socket, re-check expiry periodically or on each sensitive event.

### M6. No trust-proxy setting: rate limits and upload URLs break in production · ✅ Fixed (Phase 2)
On Render, Vercel or any reverse proxy, `app.set('trust proxy', 1)` is missing:
- `express-rate-limit` sees **the proxy's IP for every user**, so all users share one 300-request bucket and one 30-login bucket. One attacker locks everyone out of login, or normal traffic trips the limit. (`express-rate-limit` v8 also logs `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR`.)
- `req.protocol` is `http`, so `uploadFile` and `uploadAvatar` generate `http://` URLs. On your HTTPS frontend those are **mixed content** and the browser blocks the images and audio.

**Fix:** `app.set('trust proxy', 1)` when `NODE_ENV=production`. Build file URLs from a configured `PUBLIC_API_URL`, or store relative paths and resolve them on the client.

### M7. Uploads disappear on Render free tier · ✅ Fixed (`STORAGE_DRIVER=supabase`)
`render.yaml` uses `plan: free`, which has an ephemeral disk. Every deploy or restart deletes `uploads/`, and every avatar and attachment becomes a broken link. This is the practical reason to move to S3/R2 (Tier 5).
**Done:** uploads can live in a private Supabase Storage bucket (`STORAGE_DRIVER=supabase`, the default in `render.yaml`). Browsers never see a storage URL; the API still serves every file through its signed links and access checks. The server creates the bucket as private, limited to the allowed file types and 10 MB, and refuses to start if the bucket is public or the key is the public one. Files are sniffed in a staging folder before they reach the bucket.

### M8. Auth messages reveal whether an account exists · ✅ Fixed (Phase 1; register still says "email exists", rate-limited)
Login returns `"User not found with this email or username"` or `"Incorrect password"`. Register returns `"An account with this email already exists."`. Together they let an attacker list which emails and usernames are registered.
**Fix:** use one generic `"Invalid credentials"` for login. Register enumeration is harder to avoid; at least rate-limit it, which already happens.

### M9. Weak input validation on users and rooms · ✅ Fixed (Phases 1 + 3)
- Email format isn't checked.
- Username has no maximum length or character set (spaces, emoji, 10,000 characters, homoglyph look-alikes like `admіn` with a Cyrillic і).
- Passwords are `.trim()`-ed: a password of `"  secret  "` silently becomes `"secret"`. There's no maximum length either. bcrypt only uses the first 72 bytes, so very long passwords are silently truncated.
- Room names are unique but **case-sensitive**: `General` and `general` can coexist, which helps impersonation.
- Room creation is unlimited per user.

**Fix:** validate with a schema at the controller boundary. Don't trim passwords. Enforce password length 8–72. Add a case-insensitive unique index on room names (`collation: {locale:'en', strength:2}`). Cap rooms per user.

### M10. Duplicate DM conversations, and any ID creates one · ✅ Fixed (Phase 3)
`getDMMessages` and `send_direct_message` do find-then-create without a unique key. Two first messages sent at the same moment create two conversations and split the history. Any well-formed ObjectId (including your own ID, or a user that doesn't exist) creates a conversation document.
**Fix:** store `participantsKey = sorted ids joined`, add a unique index, and use `findOneAndUpdate(..., {upsert:true})`. Verify the recipient exists and isn't you.

### M11. Any member can end someone else's call · ✅ Fixed (Phase 3)
`call_end`, `call_reject` and `call_answer` relay to any `recipientId` you name with no check that a call exists between you. Combined with no rate limit, `call_user` spams incoming-call modals at anyone.
**Fix:** keep server-side call state `{callerId, calleeId}` and only relay signals between the two participants.

### M12. Tests can wipe your real database · ✅ Fixed (Phase 3)
[server/tests/dbHelper.js](server/tests/dbHelper.js) uses `process.env.MONGO_URI` (loaded from your real `.env`) **unless** `USE_MEMORY_DB` is set. It creates a database on that cluster and runs `dropDatabase()` on it. If anyone ever points `MONGO_URI` at a database name the tests reuse, or edits the helper carelessly, they destroy production data.
**Fix:** default to the in-memory server. Only use a real URI through an explicit `TEST_MONGO_URI`, and refuse to run if it contains `prod` or matches `MONGO_URI`.

---

## 🔵 Low / hardening

| # | Issue | Where | Fix |
|---|---|---|---|
| L1 | **No Content-Security-Policy on the frontend.** Helmet's CSP only covers API responses; Vercel serves the SPA with no security headers. | [client/vercel.json](client/vercel.json) | Add `headers` with a CSP (`default-src 'self'; connect-src 'self' <api> wss://<api>; img-src 'self' <api> data: blob:; media-src 'self' <api> blob:`), plus `X-Frame-Options: DENY` and `Referrer-Policy`. |
| L2 | Internal errors are sent to clients ✅ Proven: `"Cast to ObjectId failed for value…"`. `/api/health` and the 503 response include the raw DB error, which can contain the cluster hostname. | every `catch` → `error.message`; [server.js:172,184,213](server/server.js#L172) | Return generic messages in production; log details server-side. Validate IDs up front and return 400. |
| L3 | Socket.io CORS takes `CLIENT_URL` as one string, while REST splits it on commas. Setting `CLIENT_URL=a,b` breaks sockets. | [server.js:25](server/server.js#L25) | Pass the same `allowedOrigins` array to both. |
| L4 | 10 MB JSON body limit; no endpoint needs more than about 2 KB. Large JSON bodies cost memory and CPU. | [server.js:131](server/server.js#L131) | `limit: '100kb'`. |
| L5 | `morgan('dev')` runs in production, and `console.log` fires on every join and connect. | server.js, socketHandler.js | `morgan('combined')` in production; drop the per-event logs or put them behind a debug flag. |
| L6 | Leftover uploaded files are committed to git, including a `.winmd` from before the allow-list existed. | `server/uploads/` | `git rm --cached server/uploads/*`, add `server/uploads/` to `.gitignore`, keep a `.gitkeep`. |
| L7 | WebRTC uses Google STUN only. Calls fail behind symmetric NAT, and every call reveals both users' public IPs to each other (normal for P2P, but worth telling users). | [VideoCallModal.jsx:5](client/src/components/VideoCallModal.jsx#L5) | Add TURN (already in Tier 5); consider `iceTransportPolicy:'relay'` as a privacy option. |
| L8 | The client decodes the JWT by hand with `atob`, which breaks on base64url characters (`-`, `_`) and unicode. | [Whiteboard.jsx:185](client/src/components/Whiteboard.jsx#L185) | Use `user` from `AuthContext`. |

**Status:** L1 ✅ (Phase 3: CSP + security headers in `vercel.json` and `render.yaml`; tighten `connect-src`/`img-src` from `https:` to your exact API origin once it is fixed). L2 ✅ (Phase 1). L3 ✅ (Phase 1). L4 ✅ (Phase 3: 100 KB). L5 ✅ (Phase 3: `combined` logs in production, none in tests). L6 ✅ partly: `server/uploads/` is now git-ignored, but the two old files are still tracked until you run `git rm --cached server/uploads/file-*`. L7 ✅ (Phase 3: TURN via server-minted, expiring credentials at `GET /api/rtc/ice-servers`; optional relay-only mode). L8 ✅ (Phase 1).

**What's already done well:** the markdown renderer ([sanitize.js](client/src/utils/sanitize.js)) HTML-escapes first, formats second, and runs DOMPurify last with a tight allow-list. I couldn't break it, so keep that design (and update DOMPurify, C3). bcrypt for passwords, `select:false` on room passwords, helmet, CORS allow-list, auth rate limiting, an extension allow-list on uploads, and `nosniff` are all good foundations.

---

## 🐞 Functional bugs

| # | Bug | Where | Fix |
|---|---|---|---|
| B1 | **History loads the OLDEST 100 messages** ✅ Proven. Once a room has more than 100 messages, new ones never appear after a refresh. Same for DMs. | [roomController.js:90](server/controllers/roomController.js#L90), [conversationController.js:26](server/controllers/conversationController.js#L26) | `.sort({createdAt:-1}).limit(50)` then reverse; add cursor pagination (`?before=<id>`) and the compound index `{room:1, createdAt:-1}`. |
| B2 | **Thread replies show up in the main feed.** The server sends them as `receive_message`, and history doesn't filter `parentMessage`. | socketHandler.js `send_message`; `getRoomMessages` | Add `parentMessage: null` to history queries; skip messages with `parentMessage` in ChatPage's `handleReceive`. |
| B3 | **The reply count goes up by 2 for the sender**: `ThreadPanel` calls `onReplySent` *and* the `message_reply_added` listener increments again. | [ThreadPanel.jsx:70](client/src/components/ThreadPanel.jsx#L70), [ChatPage.jsx:237](client/src/pages/ChatPage.jsx#L237) | Remove `onReplySent`; trust the socket event. |
| B4 | **DM thread replies go to the wrong person.** If you reply to a message someone *sent you*, `parentMessage.recipient` is **you**, so you DM yourself. For live-received DMs the field is `recipientId`, so the reply is silently dropped. | [ThreadPanel.jsx:63](client/src/components/ThreadPanel.jsx#L63) | Recipient = the *other* participant: `sender._id === me ? recipient : sender._id`; normalize the live payload to `recipient`. |
| B5 | **Unread badges for other rooms never fire.** Each socket is in only one room at a time (`join_room` leaves the previous one), so `receive_message` for other rooms never arrives. | socketHandler.js `join_room`; ChatPage unread effect | Either join every accessible room for notification events, or emit a lightweight `room_activity` event to each member's personal channel. |
| B6 | **Read receipts are re-sent in a loop.** The server sends `messages_read` to everyone *except* the reader, so the reader's own state never records it, and every `messages` change re-emits all the same IDs. They're also marked read while the tab is hidden. | [ChatPage.jsx:278](client/src/pages/ChatPage.jsx#L278) | Update local `readBy` right after emitting; only emit when `!document.hidden`, ideally with an IntersectionObserver for messages actually on screen. |
| B7 | **Crash on browsers without `Notification`** (iOS Safari before 16.4, some webviews): `sendBrowserNotification` uses `Notification.permission` unguarded, so every incoming message throws inside the socket handler. | [ChatPage.jsx:322](client/src/pages/ChatPage.jsx#L322) | `if (!('Notification' in window)) return;` |
| B8 | Deleting a room doesn't notify people inside it. They keep a dead room open and their sends fail silently. | `deleteRoom` | `io.to(roomId).emit('room_deleted')`, then `io.in(roomId).socketsLeave(roomId)`; clear whiteboard state. |
| B9 | The socket client is websocket-only and doesn't handle `connect_error`. Behind proxies that block WS, or with an expired token, the app looks connected but nothing works. | [socket.js:14](client/src/socket.js#L14) | Allow `['websocket','polling']`; on `connect_error` with an auth error → logout; show `ConnectionBanner`. |
| B10 | Edit and delete fail silently: the handlers `return` without any error event when you aren't the owner, so the UI gives no feedback. Same for `send_message` errors. | socketHandler.js | Use socket.io acknowledgements (`socket.emit('x', data, ack)`) and show a toast on failure. |
| B11 | "Members" is derived from *people who sent messages*, so someone who joined and only reads isn't a member. | `getRoomMembers` | Fixed automatically once `Room.members` exists (C1). |

**Status:** B1–B10 ✅ fixed in Phase 3, B11 ✅ in Phase 1. History is newest-first with `?before=<id>&limit=` cursors and a "Load older messages" control; thread replies stay in their thread; unread badges come from a `room_activity` event sent to members' personal channels; read receipts are sent once per message, only while the tab is visible; every socket action supports acknowledgements and the UI reports failures.

---

## 📄 Docs that don't match the code

- README: "Virtualized chat feed". `MessageList` renders every message and isn't virtualized.
- README/task.md: "MongoDB `$text` search". `searchMessages` actually uses unescaped `$regex` (C2).
- task.md: "Avatar upload… with image type validation". There's no such validation (M3).
- task.md: "Secure bcrypt validation" for private rooms. The password is verified but never enforced (C1).

Mark these as not done, or fix the code, so the roadmap stays trustworthy.

**Status (Phase 4):** ✅ all resolved. The README no longer claims virtualization and describes search as escaped literal matching. Avatar validation now exists (Phase 2), and private rooms are enforced server-side (Phase 1). README and task.md also now describe the session model, signed files, pagination, the API and socket contract, and how to test.

---

## Fix pattern A: central authorization helpers

Most High and Critical findings come from the same missing check. Add one module and use it everywhere:

```js
// server/utils/access.js
const Room = require('../models/Room');

async function canAccessRoom(userId, roomId) {
  const room = await Room.findById(roomId).select('isPrivate members createdBy');
  if (!room) return null;
  if (!room.isPrivate) return room;
  const uid = String(userId);
  return room.members.some((m) => String(m) === uid) ? room : null;
}

async function canAccessMessage(userId, message) {
  if (message.room) return Boolean(await canAccessRoom(userId, message.room));
  const uid = String(userId);
  return String(message.sender) === uid || String(message.recipient) === uid;
}

module.exports = { canAccessRoom, canAccessMessage };
```

- REST: use a `requireRoomAccess` middleware on every `/:id/...` route.
- Socket: in `join_room`, call `canAccessRoom`. In every other room event, require `socket.rooms.has(roomId)`. In every message event, load the message and call `canAccessMessage` first.
- Add a test per rule. Right now the 18 backend tests only check the happy path; **none check that access is denied.** The exploit script used for this audit is a good template.

---

## ✅ Fix order checklist

### Phase 1: stop the leaks ✅ done (2026-12-28)
- [x] C0: crash-proof socket event wrapper
- [x] C1: `Room.members`, granted only by `/verify`, enforced on all room REST routes (`requireRoomAccess`) and every room socket event (`inRoom`); password change or going private resets members and evicts live sockets; `/verify` limited to 5 wrong guesses per user per room per 15 min; room password minimum 8; `POST /rooms/:id/leave`
- [x] H1: `/messages/:id/replies` and `/star` authorized (404 for outsiders); starred list filtered by current access
- [x] H2: pin, react and mark-read authorized; emoji must be one real emoji; at most 50 reaction groups; thread parent must be in the same room or DM
- [x] H3: `email` removed from `/auth/users`
- [x] C2: `usernameLower` exact match (backfilled at startup); username charset `[a-zA-Z0-9_.-]{3,32}`; type-checked inputs; generic login error with a timing-equalized compare; search regex escaped and capped at 100 chars
- [x] C3: `npm audit` reports 0 production vulnerabilities in both server and client (Mongoose 8 → 9, Express 4.22.3); CI now fails on high or critical advisories
- [x] H9: `.dockerignore`, non-root container, Mongo with auth and no published port, secrets required from `.env`, server refuses to start in production with a weak `JWT_SECRET`
- [x] Also: JWT pinned to HS256; generic 500 messages (L2); one CORS list for REST and sockets (L3); edit-after-delete blocked (M1); private room with no stored hash fails closed
- [ ] **You:** rotate `JWT_SECRET` and the Atlas password if a Docker image was ever built and shared

### Phase 2: abuse resistance ✅ done (2026-12-28)
- [x] H5: per-**user** token buckets for every socket event (messages: burst 10, then 2/s; calls: 3, then 1 per 20s; …), `rate_limited` feedback, disconnect after 60 rejected events in 10s, at most 10 sockets per user, `maxHttpBufferSize` 256 KB
- [x] H6: strokes rebuilt from whitelisted fields (tool, hex color, size 1–100, finite coordinates, ≤5,000 points, text ≤200); owner stamped by the server; stroke ids must be the sender's and unique; at most 5,000 strokes / 300k points per room; undo only removes your own strokes; only the creator can clear (button hidden for others)
- [x] H7: WebRTC offer/answer/ICE rebuilt to `{type, sdp}` / candidate fields with length caps; DM typing and calls only go to real users (cached check); `sanitizeFilter` **not** enabled, because it would break the server's own `$in`/`$ne` queries. Input is validated at each handler instead.
- [x] H4: `/upload` returns an `uploadId`; messages attach by id only (client `fileUrl/fileName/fileType` ignored); claimed atomically by its owner, one message per upload
- [x] H8: no static attachment serving; HMAC-signed 6h URLs (`/files/:id?exp&sig`), issued only through responses that already passed access checks, plus `GET /api/files/:id/url` to refresh (re-checks access). Files are served with `nosniff`, a sandboxing CSP, and forced download except images and audio. Message delete, room delete and orphan cleanup remove files. Quota: 200 MB / 100 files per user per 24h, plus 30 uploads per 15 min.
- [x] M3/M4 (pulled forward): magic-byte verification for every allowed type, random server-side names, image-only avatars (2 MB), profile `avatar` must be the user's own uploaded avatar
- [x] M6: `TRUST_PROXY` hop count (default 1 in production); `PUBLIC_API_URL` (https) required in production, falling back to Render's `RENDER_EXTERNAL_URL`
- [x] Legacy attachments migrated to signed URLs at startup; legacy files that fail today's content checks are never served
- [x] Tests: `tests/security-phase2.test.js` (28 tests) and a Playwright E2E with two users (signed image renders in a real browser; whiteboard stroke relays; only the creator can clear)
- Note: rate-limit and whiteboard state live in process memory. That's correct for one instance; moving them to Redis is part of Tier 5 scaling.

### Phase 3: correctness and hardening ✅ done (2026-12-28)
- [x] **M5** sessions: 15-min access token kept in memory only; rotating refresh token in an httpOnly cookie (`Path=/api/auth`, SameSite auto strict/none + Partitioned) with reuse detection; server-side `Session` records; `tokenVersion`; real logout and "sign out of all devices"; Origin check (CSRF) on cookie endpoints; live sockets re-authenticate (`reauth`), expire if not renewed, and are disconnected when their session ends; profile renames reach live sockets
- [x] **B1** newest-first history + cursor pagination + compound indexes; **B2** thread replies excluded from feeds; **B3** no double reply count; **B4** DM thread replies go to the other participant
- [x] **B5** unread badges via `room_activity`; **B6** read receipts once, visible tab only, echoed to the reader; **B7** Notification API guarded; **B8** room deletion removes it from every sidebar (`room_removed`); **B9** websocket→polling fallback, auth-aware reconnect, connection banner; **B10** acknowledgements + visible errors
- [x] **M9** case-insensitive unique room names, invisible/bidi characters rejected, max rooms per user, passwords no longer trimmed (legacy trimmed passwords still accepted)
- [x] **M10** one conversation per pair (unique `participantsKey`, atomic upsert, startup merge of old duplicates)
- [x] **M11** server-side call state: signals only between the two participants, "busy", ring timeout, hang-up on disconnect
- [x] **M12** tests use in-memory MongoDB by default; a real server only via explicit `TEST_MONGO_URI` (refused if it equals `MONGO_URI`, looks like prod, or is remote); a test-time reconnect to the real `MONGO_URI` is no longer possible; local fallback DB disabled in production
- [x] Starred privacy: `starredBy` is never sent; each viewer gets their own `starred` flag
- [x] L1, L4, L5, L6 (partly), L7: see the Low table status
- Verified: 108 backend tests (29 new for Phase 3; 4 mutation checks caught), client lint/build/unit tests, and 2 Playwright E2E flows in Chromium (reload keeps the session with nothing in localStorage, unread badge, logout survives reload)

**Still open after Phase 3**
- ~~M7: uploads on Render's ephemeral disk~~ → done: Supabase Storage driver
- Multi-instance: rate limits, presence, whiteboard and call state are in memory → Redis adapter + shared store before running more than one server
- L6: run `git rm --cached server/uploads/file-*` once (I did not change your git index)
- Tighten the CSP's `connect-src`/`img-src`/`media-src` from `https:`/`wss:` to the real API origin
- Optional: put the API behind the frontend's domain (e.g. a Vercel rewrite for `/api`) so the refresh cookie is first-party everywhere, including Safari

### Phase 4: keep it fixed ✅ done (2026-12-28)
- [x] Access-denied matrix (`server/tests/authz-matrix.test.js`, 39 tests):
  - every protected route rejects 8 kinds of bad tokens (missing, garbage, wrong secret, expired, `alg:none`, untyped, unknown session, stale `tokenVersion`), and the socket handshake rejects the same;
  - outsider vs private room over REST and socket;
  - member vs creator-only and author-only actions;
  - DMs and calls to yourself or to non-users;
  - mass assignment (forged `_id`, `sender`, `createdBy`, `members`, `tokenVersion`, `isPinned`, `readBy`, `starredBy`);
  - operator injection in query strings.
  Mutation-checked: removing a membership check, the REST author check or the `tokenVersion` check each fails the suite.
- [x] **New finding, fixed:** a refresh cookie with a real session id and a *guessed* secret was treated as token reuse, which revoked the session. ObjectIds are partly predictable, so anyone could log other users out. Now only a secret the server actually issued and later retired (`Session.retiredHashes`) counts as reuse; anything else is just invalid.
- [x] CI: `npm audit --omit=dev --audit-level=high` in both jobs; a Playwright E2E job against a MongoDB service; `permissions: contents: read`; Node 24 LTS (Node 20 is EOL) in CI and Docker; `engines` set to `>=22.12`
- [x] README and task.md rewritten to match the code (see below)
- Verified: 147 backend tests, client lint, build and unit tests, and 2 Playwright E2E flows
