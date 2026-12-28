# 🌐 WebConnect

> A modern, full-featured real-time collaboration and chat platform built with React 19, Vite, Tailwind CSS v4, Node.js, Express, Socket.io, and MongoDB.

![WebConnect Hero Banner](client/src/assets/hero.png)

---

## ✨ Features

### 💬 Real-Time Messaging & Rooms
- **Public & Private Rooms**: Create themed topic channels or password-protected private rooms with secure bcrypt validation.
- **Instant Messaging**: Low-latency message delivery powered by Socket.io.
- **Direct Messaging (1-on-1 DMs)**: Private 1-on-1 chat channels with real-time online/offline presence indicators.
- **Message Actions**: In-place message editing with `(edited)` badges, soft-deletion ("This message was deleted"), and multi-user emoji reactions.
- **Typing Indicators**: Real-time typing indicators for both active room channels and direct messages.
- **Message History**: Automatic persistent message history stored in MongoDB.

### 🎨 Collaborative Whiteboard
- **Multi-User Real-Time Canvas**: Draw simultaneously with participants in any room.
- **Full Drawing Toolkit**: Pen, Eraser, Line, Rectangle, Circle, and Text tool.
- **Color & Size Customization**: Custom color swatches, opacity, and brush width controls.
- **Real-Time Cursor Presence**: Live remote cursors with user tags showing where peers are drawing.
- **Undo / Redo Synchronization**: Full history stack synchronized across participants.
- **Late-Joiner Synchronization**: Server-side stroke state buffer (`whiteboard_state_sync`) restores the canvas for users joining mid-session.
- **Export**: One-click download of the whiteboard canvas as a high-resolution PNG image.

### 🔍 Discovery, Profiles & Notifications
- **In-Room Message Search**: Fast full-text search powered by MongoDB `$text` indexing with highlighted match keywords and jump-to-message.
- **Unread Message Badges**: Real-time notification counters with pulsing red indicator pills for rooms and DMs.
- **Browser Push Notifications**: Native HTML5 Notification API integration for background tabs.
- **User Profiles & Avatars**: Upload custom avatar images or fall back to stylized gradient initials.
- **File & Media Attachments**: Upload documents, images, and PDFs up to 10MB with instant preview and download cards.
- **Resilient Connectivity**: Automatic MongoDB retry mechanism with graceful fallback and frontend network status alert banner.

---

## 🛠️ Tech Stack

| Layer | Technology | Description |
|---|---|---|
| **Frontend** | React 19, Vite 8 | High-performance SPA with modern React hooks |
| **Styling** | Tailwind CSS v4 | Utility-first CSS with dark modern glassmorphism aesthetic |
| **Client Routing** | React Router v7 | Dynamic client-side routing & protected routes |
| **Real-Time** | Socket.io (Client & Server) | Bidirectional WebSocket communication |
| **HTTP Client** | Axios | REST API requests with auth interceptors |
| **Backend** | Node.js, Express 4 | Modular RESTful API server |
| **Database** | MongoDB + Mongoose 8 | NoSQL document database with text indexing |
| **Authentication** | JWT (JSON Web Tokens) & Bcryptjs | Secure token sessions & salt hashing |
| **File Storage** | Multer | Multi-part form-data handling for file attachments |

---

## 📐 Architecture Overview

```mermaid
graph TD
    User([Browser Client]) <-->|HTTP / REST API| Express[Express.js Server]
    User <-->|WebSockets / Socket.io| SocketHandler[Socket.io Engine]
    Express <-->|Mongoose ODM| Mongo[(MongoDB Database)]
    SocketHandler <-->|State & Persistence| Mongo
    Express <-->|Static Uploads| DiskStorage[Local Disk /uploads]
```

---

## 📁 Repository Structure

```
WebConnect/
├── client/                     # Frontend React application
│   ├── public/                 # Static assets & favicons
│   ├── src/
│   │   ├── api/axios.js        # Axios instance configured with base URL
│   │   ├── components/         # Reusable UI components
│   │   │   ├── Avatar.jsx      # Dynamic avatar with gradient initials fallback
│   │   │   ├── ConnectionBanner.jsx # Real-time DB/network status alert
│   │   │   ├── MessageInput.jsx# Chat input bar with file picker & emoji
│   │   │   ├── MessageList.jsx # Virtualized chat feed with reactions & edit
│   │   │   ├── Navbar.jsx      # Top navigation with user status & profile link
│   │   │   ├── RoomList.jsx    # Room browser, DM list & unread badges
│   │   │   ├── SearchPanel.jsx # Debounced message search modal
│   │   │   └── Whiteboard.jsx  # Multi-user synchronized canvas
│   │   ├── context/            # Global state (AuthContext)
│   │   ├── pages/              # Routed pages (Login, Register, Lobby, Chat, Profile)
│   │   ├── socket.js           # Socket.io client singleton
│   │   ├── App.jsx             # Route definitions & protected guards
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
├── server/                     # Backend Express application
│   ├── controllers/            # Route controllers (auth, room, conversation)
│   ├── middleware/             # Auth JWT verification & Multer uploads
│   ├── models/                 # Mongoose schemas (User, Room, Message, Conversation)
│   ├── routes/                 # REST API endpoints
│   ├── socket/
│   │   └── socketHandler.js    # Real-time event dispatchers & whiteboard sync
│   ├── uploads/                # File attachments storage
│   ├── server.js               # Express application entry & DB connection manager
│   └── package.json
│
├── task.md                     # Project task roadmap & progress tracker
└── README.md                   # Project documentation
```

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or higher recommended)
- [MongoDB](https://www.mongodb.com/) (Local instance or MongoDB Atlas connection URI)

### 1. Clone the Repository
```bash
git clone https://github.com/iam-Udaya/WebConnect.git
cd WebConnect
```

### 2. Configure Environment Variables

#### Backend (`server/.env`)
Create a `.env` file in the `server` folder:
```env
PORT=5000
MONGO_URI=mongodb://localhost:27017/webconnect
CLIENT_URL=http://localhost:5173
NODE_ENV=development
JWT_SECRET=your_super_secret_jwt_key_here
JWT_EXPIRES_IN=7d
```

#### Frontend (`client/.env`)
Create a `.env` file in the `client` folder:
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

### 3. Install Dependencies & Run

#### Start Backend:
```bash
cd server
npm install
npm run dev
```
The server will start on `http://localhost:5000`.

#### Start Frontend:
```bash
cd client
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## 📡 REST API Reference

### Auth (`/api/auth`)
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `POST` | `/register` | ❌ | Create new user account |
| `POST` | `/login` | ❌ | Authenticate and obtain JWT token |
| `GET` | `/me` | ✅ | Fetch current authenticated user profile |
| `GET` | `/users` | ✅ | List all registered users for direct messaging |
| `PUT` | `/profile` | ✅ | Update username or avatar URL |
| `POST` | `/avatar` | ✅ | Upload user profile avatar image |

### Rooms & Messages (`/api/rooms`)
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `GET` | `/` | ✅ | List all chat rooms |
| `POST` | `/` | ✅ | Create a new room (public or password-protected) |
| `POST` | `/:id/verify` | ✅ | Verify password for private room |
| `GET` | `/:id/messages` | ✅ | Fetch paginated room message history |
| `GET` | `/:id/messages/search?q=` | ✅ | Full-text search for messages within room |
| `PUT` | `/messages/:messageId` | ✅ | Edit message content |
| `DELETE` | `/messages/:messageId` | ✅ | Soft-delete a message |
| `POST` | `/messages/:messageId/react` | ✅ | Toggle emoji reaction |
| `POST` | `/upload` | ✅ | Upload attachment file (images, PDFs, documents) |

### Direct Messages (`/api/conversations`)
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `GET` | `/:userId/messages` | ✅ | Fetch 1-on-1 message history with target user |

### System Health (`/api/health`)
| Method | Endpoint | Auth | Description |
|---|---|:---:|---|
| `GET` | `/health` | ❌ | Returns server uptime & database connection status |

---

## ⚡ Socket.io Event Specification

### Rooms & Messaging
- `join_room` (`{ roomId }`): Join room socket channel
- `leave_room`: Leave current room channel
- `send_message` (`{ roomId, content, fileUrl, ... }`): Transmit room message
- `receive_message`: Incoming room message broadcast
- `typing` / `stop_typing` (`{ roomId }`): Room typing state broadcast
- `send_direct_message` (`{ recipientId, content, ... }`): Send 1-on-1 DM
- `receive_direct_message`: Receive incoming 1-on-1 DM
- `typing_dm` / `stop_typing_dm`: DM typing indicator
- `message_updated`, `message_deleted`, `message_reacted`: Real-time message status updates

### Collaborative Whiteboard
- `whiteboard_draw` (`{ roomId, stroke }`): Broadcast drawing stroke
- `whiteboard_cursor` (`{ roomId, cursor }`): Broadcast live cursor position
- `whiteboard_undo` (`{ roomId, odStrokeId }`): Broadcast stroke undo action
- `whiteboard_redo` (`{ roomId, stroke }`): Broadcast stroke redo action
- `whiteboard_state_request` / `whiteboard_state_sync`: Late-joiner canvas history synchronization
- `whiteboard_clear` (`{ roomId }`): Reset whiteboard canvas for room

---

## 📄 License
This project is licensed under the MIT License.
