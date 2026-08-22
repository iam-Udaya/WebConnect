import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import RoomList from '../components/RoomList';
import MessageList from '../components/MessageList';
import MessageInput from '../components/MessageInput';
import Whiteboard from '../components/Whiteboard';
import Avatar from '../components/Avatar';
import SearchPanel from '../components/SearchPanel';
import { getSocket } from '../socket';
import api from '../api/axios';

export default function ChatPage() {
  const { roomId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState([]);
  const [activeRoom, setActiveRoom] = useState(location.state?.room || null);
  const [activeUser, setActiveUser] = useState(null);
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState({});
  const [typingUsers, setTypingUsers] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [view, setView] = useState('chat'); // 'chat' | 'whiteboard'
  const [unreadCounts, setUnreadCounts] = useState({}); // { roomId/userId: number }
  const [showSearch, setShowSearch] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);

  // Refs to track active room/user for the global unread listener
  const activeRoomRef = useRef(null);
  const activeUserRef = useRef(null);
  const roomIdRef = useRef(roomId);

  // Load rooms list
  useEffect(() => {
    api.get('/rooms').then(({ data }) => setRooms(data)).catch(console.error);
  }, []);

  // If activeRoom is not set (e.g. direct URL / page refresh), find it from rooms list
  useEffect(() => {
    if (!activeRoom && !activeUser && roomId && rooms.length > 0) {
      const found = rooms.find((r) => r._id === roomId);
      if (found) {
        setActiveRoom(found);
        setActiveUser(null);
      }
    }
  }, [activeRoom, activeUser, roomId, rooms]);

  // Handle Room Selection & History
  useEffect(() => {
    if (!roomId || activeUser) return;
    const socket = getSocket();
    if (!socket) return;

    setLoadingMsgs(true);
    setMessages([]);
    setTypingUsers([]);

    // Join room via socket
    socket.emit('join_room', { roomId });

    // Load room message history via REST
    api
      .get(`/rooms/${roomId}/messages`)
      .then(({ data }) => setMessages(data))
      .catch(console.error)
      .finally(() => setLoadingMsgs(false));

    // Listeners for Room
    const handleReceive = (msg) => {
      if (msg.room === roomId) {
        setMessages((prev) => [...prev, msg]);
      }
    };

    const handleRoomUsers = (users) => {
      setOnlineUsers((prev) => ({ ...prev, [roomId]: users }));
    };

    const handleUserTyping = (data) => {
      if (data.roomId === roomId) {
        setTypingUsers((prev) => {
          if (!prev.some((u) => u.userId === data.userId)) {
            return [...prev, { userId: data.userId, username: data.username }];
          }
          return prev;
        });
      }
    };

    const handleUserStopTyping = (data) => {
      if (data.roomId === roomId) {
        setTypingUsers((prev) => prev.filter((u) => u.userId !== data.userId));
      }
    };

    socket.on('receive_message', handleReceive);
    socket.on('room_users', handleRoomUsers);
    socket.on('user_typing', handleUserTyping);
    socket.on('user_stop_typing', handleUserStopTyping);

    return () => {
      socket.off('receive_message', handleReceive);
      socket.off('room_users', handleRoomUsers);
      socket.off('user_typing', handleUserTyping);
      socket.off('user_stop_typing', handleUserStopTyping);
      socket.emit('leave_room');
    };
  }, [roomId, activeUser]);

  // Handle Direct Message Selection & History
  useEffect(() => {
    if (!activeUser) return;
    const socket = getSocket();
    if (!socket) return;

    setLoadingMsgs(true);
    setMessages([]);
    setTypingUsers([]);

    // Fetch DM history via REST
    api
      .get(`/conversations/${activeUser._id}/messages`)
      .then(({ data }) => setMessages(data.messages))
      .catch(console.error)
      .finally(() => setLoadingMsgs(false));

    // Listeners for DM
    const handleReceiveDM = (msg) => {
      if (
        msg.sender._id === activeUser._id ||
        msg.recipientId === activeUser._id
      ) {
        setMessages((prev) => [...prev, msg]);
      }
    };

    const handleDMTyping = (data) => {
      if (data.senderId === activeUser._id) {
        setTypingUsers((prev) => {
          if (!prev.some((u) => u.userId === data.senderId)) {
            return [...prev, { userId: data.senderId, username: data.username }];
          }
          return prev;
        });
      }
    };

    const handleDMStopTyping = (data) => {
      if (data.senderId === activeUser._id) {
        setTypingUsers((prev) => prev.filter((u) => u.userId !== data.senderId));
      }
    };

    socket.on('receive_direct_message', handleReceiveDM);
    socket.on('user_typing_dm', handleDMTyping);
    socket.on('user_stop_typing_dm', handleDMStopTyping);

    return () => {
      socket.off('receive_direct_message', handleReceiveDM);
      socket.off('user_typing_dm', handleDMTyping);
      socket.off('user_stop_typing_dm', handleDMStopTyping);
    };
  }, [activeUser]);

  // Universal Message Updates (Edit/Delete/React)
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleMessageUpdated = (updatedMsg) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === updatedMsg._id ? updatedMsg : m))
      );
    };

    const handleMessageDeleted = (deletedMsg) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === deletedMsg._id ? deletedMsg : m))
      );
    };

    const handleMessageReacted = (reactedMsg) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === reactedMsg._id ? reactedMsg : m))
      );
    };

    socket.on('message_updated', handleMessageUpdated);
    socket.on('message_deleted', handleMessageDeleted);
    socket.on('message_reacted', handleMessageReacted);

    return () => {
      socket.off('message_updated', handleMessageUpdated);
      socket.off('message_deleted', handleMessageDeleted);
      socket.off('message_reacted', handleMessageReacted);
    };
  }, []);

  // Keep refs in sync for the unread listener
  useEffect(() => { roomIdRef.current = roomId; }, [roomId]);
  useEffect(() => { activeRoomRef.current = activeRoom; }, [activeRoom]);
  useEffect(() => { activeUserRef.current = activeUser; }, [activeUser]);

  // --- Unread Message Tracking & Browser Notifications ---
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const sendBrowserNotification = (title, body) => {
      if (document.hidden && Notification.permission === 'granted') {
        const n = new Notification(title, { body, icon: '/vite.svg' });
        n.onclick = () => { window.focus(); n.close(); };
      }
    };

    // Request notification permission once
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }

    const handleUnreadRoomMsg = (msg) => {
      const currentRoomId = roomIdRef.current;
      const currentActiveUser = activeUserRef.current;
      if (msg.room && (msg.room !== currentRoomId || currentActiveUser)) {
        setUnreadCounts((prev) => ({
          ...prev,
          [msg.room]: (prev[msg.room] || 0) + 1,
        }));
        sendBrowserNotification(
          'WebConnect',
          `${msg.sender?.username || 'Someone'}: ${msg.content || '\ud83d\udcce Attachment'}`
        );
      }
    };

    const handleUnreadDM = (msg) => {
      const currentActiveUser = activeUserRef.current;
      const senderId = msg.sender?._id;
      if (senderId && senderId !== currentActiveUser?._id) {
        setUnreadCounts((prev) => ({
          ...prev,
          [senderId]: (prev[senderId] || 0) + 1,
        }));
        sendBrowserNotification(
          `@${msg.sender?.username || 'Someone'}`,
          msg.content || '\ud83d\udcce Attachment'
        );
      }
    };

    socket.on('receive_message', handleUnreadRoomMsg);
    socket.on('receive_direct_message', handleUnreadDM);

    return () => {
      socket.off('receive_message', handleUnreadRoomMsg);
      socket.off('receive_direct_message', handleUnreadDM);
    };
  }, []);

  const handleSelectRoom = useCallback((room) => {
    setActiveUser(null);
    setActiveRoom(room);
    activeRoomRef.current = room;
    activeUserRef.current = null;
    // Clear unread for this room
    setUnreadCounts((prev) => { const n = { ...prev }; delete n[room._id]; return n; });
    navigate(`/chat/${room._id}`, { state: { room } });
  }, [navigate]);

  const handleSelectUser = useCallback((user) => {
    setActiveRoom(null);
    setActiveUser(user);
    activeRoomRef.current = null;
    activeUserRef.current = user;
    // Clear unread for this DM
    setUnreadCounts((prev) => { const n = { ...prev }; delete n[user._id]; return n; });
  }, []);

  const handleRoomCreated = useCallback((newRoom) => {
    setRooms((prev) => [newRoom, ...prev]);
    handleSelectRoom(newRoom);
  }, [handleSelectRoom]);

  const handleSendMessage = useCallback((content, fileUrl, fileName, fileType) => {
    const socket = getSocket();
    if (!socket || (!roomId && !activeUser)) return;

    if (activeRoom && roomId) {
      socket.emit('send_message', { roomId, content, fileUrl, fileName, fileType });
    } else if (activeUser) {
      socket.emit('send_direct_message', {
        recipientId: activeUser._id,
        content,
        fileUrl,
        fileName,
        fileType,
      });
    }
  }, [activeRoom, roomId, activeUser]);

  const handleTyping = useCallback(() => {
    const socket = getSocket();
    if (!socket) return;
    if (activeRoom && roomId) {
      socket.emit('typing', { roomId });
    } else if (activeUser) {
      socket.emit('typing_dm', { recipientId: activeUser._id });
    }
  }, [activeRoom, roomId, activeUser]);

  const handleStopTyping = useCallback(() => {
    const socket = getSocket();
    if (!socket) return;
    if (activeRoom && roomId) {
      socket.emit('stop_typing', { roomId });
    } else if (activeUser) {
      socket.emit('stop_typing_dm', { recipientId: activeUser._id });
    }
  }, [activeRoom, roomId, activeUser]);

  const handleEditMessage = useCallback((messageId, content) => {
    const socket = getSocket();
    if (!socket) return;
    socket.emit('edit_message', { messageId, content });
  }, []);

  const handleDeleteMessage = useCallback((messageId) => {
    const socket = getSocket();
    if (!socket) return;
    socket.emit('delete_message', { messageId });
  }, []);

  const handleReactMessage = useCallback((messageId, emoji) => {
    const socket = getSocket();
    if (!socket) return;
    socket.emit('react_message', { messageId, emoji });
  }, []);

  const onlineUsersInRoom = onlineUsers[roomId] || [];

  return (
    <div className="h-screen flex flex-col bg-slate-950 overflow-hidden select-none">
      <Navbar roomName={activeRoom ? activeRoom.name : activeUser ? `@${activeUser.username}` : null} />

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <RoomList
          rooms={rooms}
          activeRoomId={activeRoom?._id}
          activeUserId={activeUser?._id}
          onSelectRoom={handleSelectRoom}
          onSelectUser={handleSelectUser}
          onRoomCreated={handleRoomCreated}
          onlineUsers={onlineUsers}
          unreadCounts={unreadCounts}
        />

        {/* Chat Area */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Room Header */}
          {activeRoom ? (
            <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/60 backdrop-blur-md flex items-center justify-between">
              <div>
                <h2 className="text-white font-semibold text-base flex items-center gap-1.5">
                  <span className="text-indigo-400">{activeRoom.isPrivate ? '🔒' : '#'}</span> {activeRoom.name}
                </h2>
                {activeRoom.description && (
                  <p className="text-slate-400 text-xs mt-0.5">{activeRoom.description}</p>
                )}
              </div>
              <div className="flex items-center gap-3">
                {/* Chat / Whiteboard Toggle */}
                <div className="flex items-center bg-slate-800/60 border border-slate-700/50 rounded-xl p-0.5">
                  <button
                    onClick={() => setView('chat')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                      view === 'chat'
                        ? 'bg-indigo-500/20 text-indigo-300 shadow-sm'
                        : 'text-slate-400 hover:text-slate-300'
                    }`}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    Chat
                  </button>
                  <button
                    onClick={() => setView('whiteboard')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                      view === 'whiteboard'
                        ? 'bg-violet-500/20 text-violet-300 shadow-sm'
                        : 'text-slate-400 hover:text-slate-300'
                    }`}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="M2 2l7.586 7.586" /><circle cx="11" cy="11" r="2" />
                    </svg>
                    Whiteboard
                  </button>
                </div>
                {/* Search Button */}
                <button
                  onClick={() => setShowSearch((s) => !s)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${
                    showSearch
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      : 'text-slate-400 hover:text-slate-300 border-slate-700/50 hover:bg-slate-800/60'
                  }`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
                  </svg>
                  Search
                </button>
                {onlineUsersInRoom.length > 0 && (
                  <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-full">
                    <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
                    <span className="text-emerald-400 text-xs font-medium">
                      {onlineUsersInRoom.length} online
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : activeUser ? (
            <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/60 backdrop-blur-md flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Avatar user={activeUser} size="md" />
                <div>
                  <h2 className="text-white font-semibold text-base">@{activeUser.username}</h2>
                  <p className="text-indigo-400 text-xs font-medium">Private 1-on-1 Direct Message</p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Content Area: Chat or Whiteboard */}
          <div className="flex-1 flex flex-col overflow-hidden bg-slate-950/60 relative">
            {/* Search Panel Overlay */}
            {showSearch && activeRoom && (
              <SearchPanel
                roomId={roomId}
                onClose={() => setShowSearch(false)}
                onSelectMessage={(msgId) => {
                  setHighlightedMessageId(msgId);
                  // Clear highlight after animation
                  setTimeout(() => setHighlightedMessageId(null), 3000);
                }}
              />
            )}

            {view === 'whiteboard' && activeRoom ? (
              <Whiteboard roomId={roomId} />
            ) : (
              <>
                <MessageList
                  messages={messages}
                  loading={loadingMsgs}
                  typingUsers={typingUsers}
                  onEditMessage={handleEditMessage}
                  onDeleteMessage={handleDeleteMessage}
                  onReactMessage={handleReactMessage}
                  highlightedMessageId={highlightedMessageId}
                />
                <MessageInput
                  onSend={handleSendMessage}
                  onTyping={handleTyping}
                  onStopTyping={handleStopTyping}
                  disabled={!roomId && !activeUser}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
