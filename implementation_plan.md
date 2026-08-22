# WebConnect — MVP Implementation Plan

## Overview

**WebConnect** is a real-time chat application for teams, students, developers,
and groups that need instant communication. The MVP focuses on the minimum set
of features needed to deliver a fully functional chat experience.

---

## MVP Scope

| # | Feature | Description |
|---|---|---|
| 1 | **JWT Authentication** | Register, login, secure token-based sessions |
| 2 | **Create / Join Chat Room** | Users can create named rooms or join existing ones |
| 3 | **Real-time Messaging** | Instant message delivery via Socket.io |
| 4 | **Message History** | Load previous messages when joining a room (stored in MongoDB) |
| 5 | **Room-based Communication** | Messages are isolated per room |
| 6 | **Secure Logout** | Clear token, disconnect socket |

> [!IMPORTANT]
> Everything outside this list is OUT OF SCOPE for the MVP. No file uploads,
> no user profiles, no notifications, no admin panel.

---

## Tech Stack (Final)

| Layer | Technology | Version |
|---|---|---|
| Frontend | React + Vite | 18.x / 5.x |
| Styling | Tailwind CSS | 4.x |
| Routing | React Router DOM | 6.x |
| HTTP Client | Axios | 1.x |
| Real-time | Socket.io-client | 4.x |
| Backend | Express.js | 4.x |
| Real-time | Socket.io | 4.x |
| Auth | JSON Web Token (JWT) | 9.x |
| Password Hash | Bcryptjs | 2.x |
| Database | MongoDB + Mongoose | 7.x / 8.x |
| Env | dotenv | 16.x |

---

## Proposed File Structure

```
WebConnect/
├── client/                         # React Frontend
│   └── src/
│       ├── components/
│       │   ├── Navbar.jsx           # Top nav with logout
│       │   ├── MessageList.jsx      # Chat messages display
│       │   ├── MessageInput.jsx     # Send message input
│       │   └── RoomList.jsx         # List of available rooms
│       ├── pages/
│       │   ├── LoginPage.jsx        # Login form
│       │   ├── RegisterPage.jsx     # Register form
│       │   ├── LobbyPage.jsx        # Room browser / create
│       │   └── ChatPage.jsx         # Active chat room
│       ├── context/
│       │   └── AuthContext.jsx      # JWT auth state
│       ├── api/
│       │   └── axios.js             # Axios instance with base URL
│       ├── socket.js                # Socket.io client setup
│       ├── App.jsx                  # Router + protected routes
│       └── main.jsx
│
└── server/                         # Express Backend
    ├── models/
    │   ├── User.js                  # name, email, password (hashed)
    │   ├── Room.js                  # name, createdBy, createdAt
    │   └── Message.js               # room, sender, content, timestamp
    ├── routes/
    │   ├── authRoutes.js            # POST /api/auth/register, /login
    │   └── roomRoutes.js            # GET/POST /api/rooms
    ├── controllers/
    │   ├── authController.js
    │   └── roomController.js
    ├── middleware/
    │   └── authMiddleware.js        # Verify JWT token
    ├── socket/
    │   └── socketHandler.js         # Socket.io events (join, message, leave)
    └── server.js
```

---

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | ❌ | Register new user |
| POST | `/api/auth/login` | ❌ | Login, returns JWT |
| GET | `/api/rooms` | ✅ | List all rooms |
| POST | `/api/rooms` | ✅ | Create a new room |
| GET | `/api/rooms/:id/messages` | ✅ | Fetch message history |

## Socket.io Events

| Event | Direction | Description |
|---|---|---|
| `join_room` | Client → Server | Join a specific chat room |
| `send_message` | Client → Server | Send a message to the room |
| `receive_message` | Server → Client | Broadcast new message to room |
| `room_users` | Server → Client | List of online users in room |
| `leave_room` | Client → Server | Leave room on logout/navigate |

---

## Build Phases

### Phase 1 — Backend (Auth + Rooms + Socket)
- User model, auth routes (register/login with bcrypt + JWT)
- Room model + routes
- Message model
- Socket.io integration with room-based messaging + message persistence

### Phase 2 — Frontend (UI + Integration)
- Auth pages (Login / Register) wired to API
- Auth context + protected routes
- Lobby page (list + create rooms)
- Chat page (real-time messages + history)
- Navbar with logout

### Phase 3 — Polish
- Loading states, error handling
- Timestamps on messages
- Auto-scroll to latest message
- Responsive layout

---

## Verification Plan

- Register a user → Login → Receive JWT stored in localStorage
- Create a room → See it appear in lobby
- Open two browser tabs → Send message → Both tabs receive it in real-time
- Reload page → Message history loads from MongoDB
- Logout → Token cleared, socket disconnected, redirected to login
