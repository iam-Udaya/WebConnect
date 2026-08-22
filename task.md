# WebConnect — Task Roadmap

## ✅ Completed (MVP + Beyond)

- [x] JWT Authentication (Register / Login / Logout)
- [x] Create / Join Chat Rooms
- [x] Real-time Messaging (Socket.io)
- [x] Message History (MongoDB)
- [x] Room-based Communication
- [x] Secure Logout
- [x] Private Rooms (password-protected)
- [x] Direct Messages (1-on-1 DMs)
- [x] Message Edit & Delete
- [x] Emoji Reactions
- [x] Typing Indicators (rooms + DMs)
- [x] File Attachments (Multer)
- [x] Online Users per Room
- [x] Collaborative Whiteboard (draw, undo/redo, clear, late-joiner sync)

---

## 🔥 Tier 1 — High Impact (Do First)

- [ ] **Unread Message Badges & Notifications**
  - [ ] Track unread count per room/DM
  - [ ] Show badge counts in sidebar
  - [ ] Browser push notifications (Notification API) for background tabs

- [ ] **User Profiles & Avatars**
  - [ ] Profile page (view/edit username, upload avatar)
  - [ ] Display avatars in chat bubbles, sidebar, and online user list
  - [ ] Default generated avatar (initials/gradient) as fallback

- [ ] **Message Search**
  - [ ] Add MongoDB `$text` index on Message content
  - [ ] Search API endpoint (`GET /api/rooms/:id/messages/search?q=`)
  - [ ] Search UI with highlighted results

- [ ] **README & Demo**
  - [ ] Record a GIF/video demo of the app
  - [ ] Write polished README (screenshots, features, tech stack, setup guide)
  - [ ] Add live demo link once deployed

---

## ⚡ Tier 2 — Production Readiness

- [ ] **Deploy Live**
  - [ ] Frontend → Vercel or Netlify
  - [ ] Backend → Railway, Render, or Fly.io
  - [ ] Database → MongoDB Atlas (free cluster)
  - [ ] Configure environment variables in production
  - [ ] Test full flow on live URL

- [ ] **Security Hardening**
  - [ ] Rate limiting on auth routes (`express-rate-limit`)
  - [ ] Input sanitization (prevent XSS — `DOMPurify` on client)
  - [ ] Helmet middleware for HTTP headers
  - [ ] File upload validation (size limits, allowed MIME types)
  - [ ] Sanitize MongoDB queries (prevent injection)

- [ ] **Responsive Mobile UI**
  - [ ] Collapsible/drawer sidebar on mobile
  - [ ] Touch-friendly message actions (long-press for edit/delete/react)
  - [ ] Test on small screens (375px–768px)
  - [ ] Mobile-friendly whiteboard controls

---

## 🎯 Tier 3 — Differentiators (Stand Out)

- [ ] **Read Receipts**
  - [ ] Track which users have read a message
  - [ ] Show "Seen by X" indicators on messages

- [ ] **Voice Messages**
  - [ ] Record audio using MediaRecorder API
  - [ ] Upload and send voice clips
  - [ ] Playback with waveform visualization

- [ ] **Thread Replies**
  - [ ] Reply to a specific message (Slack-style threads)
  - [ ] Show reply count and linked parent message
  - [ ] Thread view panel

- [ ] **Light/Dark Theme Toggle**
  - [ ] Add theme toggle in navbar
  - [ ] Respect `prefers-color-scheme` system preference
  - [ ] Store preference in localStorage
