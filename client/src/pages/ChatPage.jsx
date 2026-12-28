import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import RoomList from '../components/RoomList';
import MessageList from '../components/MessageList';
import MessageInput from '../components/MessageInput';
import Whiteboard from '../components/Whiteboard';
import Avatar from '../components/Avatar';
import SearchPanel from '../components/SearchPanel';
import ThreadPanel from '../components/ThreadPanel';
import PinnedMessagesBar from '../components/PinnedMessagesBar';
import StarredPanel from '../components/StarredPanel';
import RoomManageModal from '../components/RoomManageModal';
import VideoCallModal from '../components/VideoCallModal';
import { playSentSound, playReceivedSound, playMentionSound } from '../utils/sounds';
import { getSocket } from '../socket';
import api from '../api/axios';

const PAGE_SIZE = 50;
const ACK_TIMEOUT_MS = 8000;

/** Live updates replace a message object; keep the viewer-only `starred` flag. */
const mergeUpdate = (prev, updated) =>
  prev.map((m) => (m._id === updated._id ? { ...updated, starred: m.starred } : m));

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

export default function ChatPage() {
  const { roomId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [rooms, setRooms] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [activeRoom, setActiveRoom] = useState(location.state?.room || null);
  const [activeUser, setActiveUser] = useState(null);
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState({});
  const [typingUsers, setTypingUsers] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [view, setView] = useState('chat'); // 'chat' | 'whiteboard'
  const [unreadCounts, setUnreadCounts] = useState({}); // { roomId/userId: number }
  const [showSearch, setShowSearch] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [roomModalTab, setRoomModalTab] = useState(null); // null | 'members' | 'settings'
  const [callSession, setCallSession] = useState(null);
  const [pinnedMessages, setPinnedMessages] = useState([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [droppedFile, setDroppedFile] = useState(null);
  const dragCounterRef = useRef(0);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [activeThreadMessage, setActiveThreadMessage] = useState(null);
  const [serverNotice, setServerNotice] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  const noticeTimerRef = useRef(null);
  const sentReadRef = useRef(new Set());

  const showNotice = useCallback((text) => {
    setServerNotice(text);
    clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setServerNotice(''), 3500);
  }, []);
  useEffect(() => () => clearTimeout(noticeTimerRef.current), []);

  /** Emits with an acknowledgement; shows the server's reason (or a timeout) on failure. */
  const emitWithFeedback = useCallback((event, data, failText = 'That did not go through.') => {
    const socket = getSocket();
    if (!socket) return;
    socket.timeout(ACK_TIMEOUT_MS).emit(event, data, (err, res) => {
      if (err) showNotice(`${failText} Check your connection and try again.`);
      else if (res && res.ok === false) showNotice(res.error || failText);
    });
  }, [showNotice]);

  // Refs to track active room/user for the global unread listener
  const activeRoomRef = useRef(null);
  const activeUserRef = useRef(null);
  const roomIdRef = useRef(roomId);

  // Load rooms list & workspace users (for @mentions)
  useEffect(() => {
    api.get('/rooms').then(({ data }) => setRooms(data)).catch(console.error);
    api.get('/auth/users').then(({ data }) => setAllUsers(data)).catch(console.error);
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
    setHasMore(false);
    setPinnedMessages([]);
    setTypingUsers([]);

    // Join room via socket (and re-join on reconnect)
    const joinRoom = () => socket.emit('join_room', { roomId });
    joinRoom();

    // Load room message history & pinned messages via REST
    api
      .get(`/rooms/${roomId}/messages`, { params: { limit: PAGE_SIZE } })
      .then(({ data }) => {
        setMessages(data);
        setHasMore(data.length >= PAGE_SIZE);
      })
      .catch((err) => {
        if (err.response?.status === 403) {
          navigate('/lobby', { replace: true, state: { lockedRoomId: roomId } });
        } else if (err.response?.status === 404 || err.response?.status === 400) {
          navigate('/lobby', { replace: true });
        } else {
          console.error(err);
        }
      })
      .finally(() => setLoadingMsgs(false));

    api
      .get(`/rooms/${roomId}/pinned`)
      .then(({ data }) => setPinnedMessages(data || []))
      .catch(() => {});

    // Listeners for Room
    const handleReceive = (msg) => {
      // Thread replies belong to their thread, not the main feed.
      if (msg.room === roomId && !msg.parentMessage) {
        setMessages((prev) => (prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]));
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

    socket.on('connect', joinRoom);
    socket.on('receive_message', handleReceive);
    socket.on('room_users', handleRoomUsers);
    socket.on('user_typing', handleUserTyping);
    socket.on('user_stop_typing', handleUserStopTyping);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('receive_message', handleReceive);
      socket.off('room_users', handleRoomUsers);
      socket.off('user_typing', handleUserTyping);
      socket.off('user_stop_typing', handleUserStopTyping);
      socket.emit('leave_room');
    };
  }, [roomId, activeUser, navigate]);

  // Feedback when the server throttles or rejects an action (otherwise it would fail silently).
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const handleLimited = () => showNotice('You are doing that too fast. Please slow down.');
    const handleError = (err) => {
      if (err?.message) showNotice(err.message);
    };
    socket.on('rate_limited', handleLimited);
    socket.on('error', handleError);
    return () => {
      socket.off('rate_limited', handleLimited);
      socket.off('error', handleError);
    };
  }, [showNotice]);

  // Server-side access changes: refused on join, or removed (left / password changed / room deleted).
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const NOTICES = {
      password_changed: 'The room password was changed. Enter the new password to rejoin.',
      deleted: 'This room was deleted.',
      left: 'You left this room.',
    };

    const handleRevoked = ({ roomId: revokedId, reason }) => {
      setRooms((prev) =>
        reason === 'deleted'
          ? prev.filter((r) => r._id !== revokedId)
          : prev.map((r) => (r._id === revokedId ? { ...r, hasAccess: !r.isPrivate } : r))
      );
      if (revokedId !== roomIdRef.current || activeUserRef.current) return;
      setActiveRoom(null);
      setMessages([]);
      navigate('/lobby', {
        replace: true,
        state: reason === 'password_changed' ? { lockedRoomId: revokedId, accessNotice: NOTICES[reason] } : null,
      });
    };

    const handleDenied = ({ roomId: deniedId }) => {
      if (deniedId !== roomIdRef.current || activeUserRef.current) return;
      navigate('/lobby', { replace: true, state: { lockedRoomId: deniedId } });
    };

    // A room was deleted by its creator: drop it from everyone's sidebar.
    const handleRemoved = ({ roomId: removedId }) => {
      setRooms((prev) => prev.filter((r) => r._id !== removedId));
      setUnreadCounts((prev) => {
        if (!(removedId in prev)) return prev;
        const n = { ...prev };
        delete n[removedId];
        return n;
      });
    };

    socket.on('room_access_revoked', handleRevoked);
    socket.on('room_access_denied', handleDenied);
    socket.on('room_removed', handleRemoved);
    return () => {
      socket.off('room_access_revoked', handleRevoked);
      socket.off('room_access_denied', handleDenied);
      socket.off('room_removed', handleRemoved);
    };
  }, [navigate]);

  // Handle Direct Message Selection & History
  useEffect(() => {
    if (!activeUser) return;
    const socket = getSocket();
    if (!socket) return;

    setLoadingMsgs(true);
    setMessages([]);
    setHasMore(false);
    setTypingUsers([]);

    // Fetch DM history via REST (newest page)
    api
      .get(`/conversations/${activeUser._id}/messages`, { params: { limit: PAGE_SIZE } })
      .then(({ data }) => {
        setMessages(data.messages);
        setHasMore(Boolean(data.hasMore));
      })
      .catch(console.error)
      .finally(() => setLoadingMsgs(false));

    // Listeners for DM
    const handleReceiveDM = (msg) => {
      if (msg.parentMessage) return; // thread reply: shown in its thread only
      const other = msg.recipient || msg.recipientId;
      if (msg.sender?._id === activeUser._id || other === activeUser._id) {
        setMessages((prev) => (prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]));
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

    const handleMessageUpdated = (updatedMsg) => setMessages((prev) => mergeUpdate(prev, updatedMsg));
    const handleMessageDeleted = (deletedMsg) => setMessages((prev) => mergeUpdate(prev, deletedMsg));
    const handleMessageReacted = (reactedMsg) => setMessages((prev) => mergeUpdate(prev, reactedMsg));

    const handleMessagesRead = ({ messageIds, user: readerUser, readAt }) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (messageIds.includes(m._id)) {
            const currentReadBy = m.readBy ? [...m.readBy] : [];
            const alreadyIn = currentReadBy.some(
              (r) => (r.user?._id || r.user) === readerUser._id
            );
            if (!alreadyIn) {
              currentReadBy.push({ user: readerUser, readAt });
            }
            return { ...m, readBy: currentReadBy };
          }
          return m;
        })
      );
    };

    const handleReplyAdded = ({ parentMessageId }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m._id === parentMessageId
            ? { ...m, replyCount: (m.replyCount || 0) + 1 }
            : m
        )
      );
    };

    const handleMessagePinned = (pinnedMsg) => {
      setMessages((prev) => mergeUpdate(prev, pinnedMsg));
      setPinnedMessages((prev) => {
        if (pinnedMsg.isPinned) {
          const filtered = prev.filter((m) => m._id !== pinnedMsg._id);
          return [pinnedMsg, ...filtered];
        }
        return prev.filter((m) => m._id !== pinnedMsg._id);
      });
    };

    socket.on('message_updated', handleMessageUpdated);
    socket.on('message_deleted', handleMessageDeleted);
    socket.on('message_reacted', handleMessageReacted);
    socket.on('messages_read', handleMessagesRead);
    socket.on('message_reply_added', handleReplyAdded);
    socket.on('message_pinned', handleMessagePinned);

    return () => {
      socket.off('message_updated', handleMessageUpdated);
      socket.off('message_deleted', handleMessageDeleted);
      socket.off('message_reacted', handleMessageReacted);
      socket.off('messages_read', handleMessagesRead);
      socket.off('message_reply_added', handleReplyAdded);
      socket.off('message_pinned', handleMessagePinned);
    };
  }, []);

  // Track tab visibility: messages are only "read" while the tab is actually visible.
  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Emit read receipts for messages on screen, once each.
  useEffect(() => {
    if (!messages.length || !user || !pageVisible) return;
    const socket = getSocket();
    if (!socket) return;

    const sent = sentReadRef.current;
    const unreadFromOthers = messages
      .filter((m) => {
        if (m.isDeleted || sent.has(m._id) || m.sender?._id === user._id) return false;
        return !m.readBy?.some((r) => (r.user?._id || r.user) === user._id);
      })
      .map((m) => m._id)
      .slice(-200);
    // Remembered locally so a later `messages` change does not re-send the same ids
    // (the server's messages_read echo then records them in readBy).
    unreadFromOthers.forEach((id) => sent.add(id));

    if (unreadFromOthers.length > 0) {
      if (activeRoom && roomId) {
        socket.emit('mark_messages_read', { messageIds: unreadFromOthers, roomId });
      } else if (activeUser) {
        socket.emit('mark_messages_read', {
          messageIds: unreadFromOthers,
          recipientId: activeUser._id,
        });
      }
    }
  }, [messages, user, activeRoom, roomId, activeUser, pageVisible]);

  // Keep refs in sync for the unread listener
  useEffect(() => { roomIdRef.current = roomId; }, [roomId]);
  useEffect(() => { activeRoomRef.current = activeRoom; }, [activeRoom]);
  useEffect(() => { activeUserRef.current = activeUser; }, [activeUser]);

  // --- Unread Message Tracking & Browser Notifications ---
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const isUserMentioned = (content) => {
      if (!content || !user?.username) return false;
      const escaped = user.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|\\s)@${escaped}\\b`, 'i').test(content);
    };

    // Browsers without the Notification API (older iOS Safari, some webviews) just skip it.
    const sendBrowserNotification = (title, body, force = false) => {
      if (!canNotify()) return;
      try {
        if ((document.hidden || force) && Notification.permission === 'granted') {
          const n = new Notification(title, { body, icon: '/vite.svg' });
          n.onclick = () => { window.focus(); n.close(); };
        }
      } catch {
        /* some mobile browsers throw on `new Notification` */
      }
    };

    // Request notification permission once
    if (canNotify() && Notification.permission === 'default') {
      Notification.requestPermission().catch?.(() => {});
    }

    // Messages in the room that is open (the socket is joined only to that room).
    const handleUnreadRoomMsg = (msg) => {
      const isOwnMsg = msg.sender?._id === user?._id;
      if (isOwnMsg) return;
      const mentioned = isUserMentioned(msg.content);
      if (mentioned) playMentionSound();
      else playReceivedSound();
      if (mentioned && document.hidden) {
        sendBrowserNotification(
          `🔔 @${msg.sender?.username || 'Someone'} mentioned you`,
          msg.content || '\ud83d\udcce Attachment'
        );
      }
    };

    // New messages in rooms you are a member of but not looking at (unread badges).
    const handleRoomActivity = (evt) => {
      if (!evt?.roomId || evt.sender?._id === user?._id) return;
      const viewingIt = evt.roomId === roomIdRef.current && !activeUserRef.current;
      if (viewingIt) return;
      const mentioned = isUserMentioned(evt.preview);
      if (mentioned) playMentionSound();
      setUnreadCounts((prev) => ({ ...prev, [evt.roomId]: (prev[evt.roomId] || 0) + 1 }));
      sendBrowserNotification(
        mentioned ? `🔔 @${evt.sender?.username || 'Someone'} mentioned you in #${evt.roomName}` : `#${evt.roomName}`,
        `${evt.sender?.username || 'Someone'}: ${evt.preview || '\ud83d\udcce Attachment'}`,
        mentioned
      );
    };

    const handleUnreadDM = (msg) => {
      if (msg.parentMessage) return;
      const currentActiveUser = activeUserRef.current;
      const senderId = msg.sender?._id;
      const isOwnMsg = senderId === user?._id;

      if (!isOwnMsg) {
        playReceivedSound();
      }

      if (senderId && !isOwnMsg && senderId !== currentActiveUser?._id) {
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

    const handleIncomingCall = ({ from, offer, callType }) => {
      setCallSession((prev) => {
        if (prev) {
          socket.emit('call_reject', { recipientId: from._id });
          return prev;
        }
        return { mode: 'incoming', peer: from, callType, offer };
      });
    };

    socket.on('receive_message', handleUnreadRoomMsg);
    socket.on('room_activity', handleRoomActivity);
    socket.on('receive_direct_message', handleUnreadDM);
    socket.on('incoming_call', handleIncomingCall);

    return () => {
      socket.off('receive_message', handleUnreadRoomMsg);
      socket.off('room_activity', handleRoomActivity);
      socket.off('receive_direct_message', handleUnreadDM);
      socket.off('incoming_call', handleIncomingCall);
    };
  }, [user?._id, user?.username]);

  const handleSelectRoom = useCallback((room) => {
    setActiveUser(null);
    setActiveRoom(room);
    setRooms((prev) => prev.map((r) => (r._id === room._id ? { ...r, ...room } : r)));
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

  // `upload` is the server's upload record ({ uploadId, ... }); only its id is sent.
  const handleSendMessage = useCallback((content, upload) => {
    if (!getSocket() || (!roomId && !activeUser)) return;
    const uploadId = upload?.uploadId;

    if (activeRoom && roomId) {
      emitWithFeedback('send_message', { roomId, content, uploadId }, 'Message not sent.');
      playSentSound();
    } else if (activeUser) {
      emitWithFeedback('send_direct_message', { recipientId: activeUser._id, content, uploadId }, 'Message not sent.');
      playSentSound();
    }
  }, [activeRoom, roomId, activeUser, emitWithFeedback]);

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
    emitWithFeedback('edit_message', { messageId, content }, 'Edit not saved.');
  }, [emitWithFeedback]);

  const handleDeleteMessage = useCallback((messageId) => {
    emitWithFeedback('delete_message', { messageId }, 'Message not deleted.');
  }, [emitWithFeedback]);

  const handleReactMessage = useCallback((messageId, emoji) => {
    const socket = getSocket();
    if (!socket) return;
    socket.emit('react_message', { messageId, emoji });
  }, []);

  const handlePinMessage = useCallback((messageId) => {
    const socket = getSocket();
    if (!socket) return;
    socket.emit('pin_message', { messageId });
  }, []);

  const handleStarMessage = useCallback(async (messageId) => {
    try {
      const { data } = await api.post(`/rooms/messages/${messageId}/star`);
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, starred: data.starred } : m))
      );
    } catch (err) {
      console.error('Failed to star message:', err);
    }
  }, []);

  // Older history, one page at a time (cursor = oldest message on screen).
  const handleLoadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore || !messages.length) return;
    const before = messages[0]._id;
    setLoadingOlder(true);
    try {
      let older;
      let more;
      if (activeUser) {
        const { data } = await api.get(`/conversations/${activeUser._id}/messages`, { params: { before, limit: PAGE_SIZE } });
        older = data.messages;
        more = Boolean(data.hasMore);
      } else if (roomId) {
        const { data } = await api.get(`/rooms/${roomId}/messages`, { params: { before, limit: PAGE_SIZE } });
        older = data;
        more = data.length >= PAGE_SIZE;
      } else {
        return;
      }
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m._id));
        return [...older.filter((m) => !seen.has(m._id)), ...prev];
      });
      setHasMore(more);
    } catch (err) {
      console.error('Failed to load older messages:', err);
      showNotice('Could not load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasMore, messages, activeUser, roomId, showNotice]);

  const jumpToMessage = useCallback((msgId) => {
    setHighlightedMessageId(msgId);
    setTimeout(() => setHighlightedMessageId(null), 3000);
  }, []);

  const onlineUsersInRoom = onlineUsers[roomId] || [];

  const mentionUsers = useMemo(() => {
    if (activeUser) {
      return [activeUser];
    }
    const roomOnline = onlineUsers[roomId] || [];
    const onlineIds = new Set(roomOnline.map((u) => u.userId));
    const merged = allUsers
      .filter((u) => u._id !== user?._id)
      .map((u) => ({
        ...u,
        isOnline: onlineIds.has(u._id),
      }));
    // Prioritize users currently online in the room
    merged.sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
    return merged;
  }, [activeUser, allUsers, onlineUsers, roomId, user?._id]);

  return (
    <div className="h-screen flex flex-col bg-slate-950 overflow-hidden select-none">
      <Navbar
        roomName={activeRoom ? activeRoom.name : activeUser ? `@${activeUser.username}` : null}
        onToggleSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
      />

      <div className="flex flex-1 overflow-hidden relative">
        {/* Mobile Backdrop */}
        {isMobileSidebarOpen && (
          <div
            onClick={() => setIsMobileSidebarOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden"
          />
        )}

        {/* Sidebar Drawer */}
        <div
          className={`fixed inset-y-0 left-0 z-50 md:static md:z-auto transition-transform duration-200 ease-in-out flex flex-col h-full ${
            isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
          }`}
        >
          <RoomList
            rooms={rooms}
            activeRoomId={activeRoom?._id}
            activeUserId={activeUser?._id}
            onSelectRoom={(room) => {
              handleSelectRoom(room);
              setIsMobileSidebarOpen(false);
            }}
            onSelectUser={(user) => {
              handleSelectUser(user);
              setIsMobileSidebarOpen(false);
            }}
            onRoomCreated={(room) => {
              handleRoomCreated(room);
              setIsMobileSidebarOpen(false);
            }}
            onlineUsers={onlineUsers}
            unreadCounts={unreadCounts}
          />
        </div>

        {/* Chat Area */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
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
                {/* Starred Messages Button */}
                <button
                  onClick={() => setShowStarred((s) => !s)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${
                    showStarred
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      : 'text-slate-400 hover:text-slate-300 border-slate-700/50 hover:bg-slate-800/60'
                  }`}
                  title="View your starred messages"
                >
                  <span>⭐</span>
                  <span className="hidden sm:inline">Starred</span>
                </button>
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
                  <button
                    type="button"
                    onClick={() => setRoomModalTab('members')}
                    className="flex items-center gap-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 px-2.5 py-1 rounded-full transition-colors"
                    title="View room members"
                  >
                    <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
                    <span className="text-emerald-400 text-xs font-medium">
                      {onlineUsersInRoom.length} online
                    </span>
                  </button>
                )}
                {/* Room Members & Settings Button */}
                <button
                  type="button"
                  onClick={() => setRoomModalTab('settings')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white border border-slate-700/50 hover:bg-slate-800/60 transition-all"
                  title="Room members & settings"
                >
                  <span>⚙️</span>
                </button>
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
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCallSession({ mode: 'outgoing', peer: activeUser, callType: 'audio' })
                  }
                  disabled={Boolean(callSession)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-emerald-600/20 text-slate-300 hover:text-emerald-300 border border-slate-700/60 hover:border-emerald-500/40 disabled:opacity-40 transition-all"
                  title="Start voice call"
                >
                  <span>📞</span>
                  <span className="hidden sm:inline">Call</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCallSession({ mode: 'outgoing', peer: activeUser, callType: 'video' })
                  }
                  disabled={Boolean(callSession)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-indigo-600/20 text-slate-300 hover:text-indigo-300 border border-slate-700/60 hover:border-indigo-500/40 disabled:opacity-40 transition-all"
                  title="Start video call"
                >
                  <span>📹</span>
                  <span className="hidden sm:inline">Video</span>
                </button>
                <button
                  onClick={() => setShowStarred((s) => !s)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${
                    showStarred
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      : 'text-slate-400 hover:text-slate-300 border-slate-700/50 hover:bg-slate-800/60'
                  }`}
                  title="View your starred messages"
                >
                  <span>⭐</span>
                  <span className="hidden sm:inline">Starred</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Content Area: Chat or Whiteboard */}
          <div className="flex-1 flex overflow-hidden bg-slate-950/60 relative">
            <div
              className="flex-1 flex flex-col overflow-hidden relative min-w-0"
              onDragEnter={(e) => {
                if (view === 'whiteboard' || (!roomId && !activeUser)) return;
                if (e.dataTransfer?.types?.includes('Files')) {
                  e.preventDefault();
                  dragCounterRef.current += 1;
                  setIsDraggingFile(true);
                }
              }}
              onDragOver={(e) => {
                if (view === 'whiteboard' || (!roomId && !activeUser)) return;
                if (e.dataTransfer?.types?.includes('Files')) {
                  e.preventDefault();
                }
              }}
              onDragLeave={(e) => {
                if (view === 'whiteboard' || (!roomId && !activeUser)) return;
                e.preventDefault();
                dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
                if (dragCounterRef.current === 0) {
                  setIsDraggingFile(false);
                }
              }}
              onDrop={(e) => {
                if (view === 'whiteboard' || (!roomId && !activeUser)) return;
                e.preventDefault();
                dragCounterRef.current = 0;
                setIsDraggingFile(false);
                const file = e.dataTransfer?.files?.[0];
                if (file) setDroppedFile(file);
              }}
            >
              {/* Drag-and-Drop File Upload Overlay */}
              {isDraggingFile && (
                <div className="absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-indigo-400 bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center gap-2 pointer-events-none">
                  <span className="text-4xl">📎</span>
                  <p className="text-white font-semibold text-base">Drop file to attach</p>
                  <p className="text-slate-400 text-xs">Images, PDFs, documents up to 10MB</p>
                </div>
              )}

              {/* Search Panel Overlay */}
              {showSearch && activeRoom && (
                <SearchPanel
                  roomId={roomId}
                  onClose={() => setShowSearch(false)}
                  onSelectMessage={(msgId) => {
                    setHighlightedMessageId(msgId);
                    setTimeout(() => setHighlightedMessageId(null), 3000);
                  }}
                />
              )}

              {view === 'whiteboard' && activeRoom ? (
                <Whiteboard
                  roomId={roomId}
                  canClear={String(activeRoom.createdBy?._id || activeRoom.createdBy) === String(user?._id)}
                />
              ) : (
                <>
                  {activeRoom && (
                    <PinnedMessagesBar
                      pinnedMessages={pinnedMessages}
                      onJumpToMessage={jumpToMessage}
                      onUnpinMessage={handlePinMessage}
                    />
                  )}
                  <MessageList
                    messages={messages}
                    loading={loadingMsgs}
                    typingUsers={typingUsers}
                    onEditMessage={handleEditMessage}
                    onDeleteMessage={handleDeleteMessage}
                    onReactMessage={handleReactMessage}
                    onOpenThread={(msg) => setActiveThreadMessage(msg)}
                    onPinMessage={activeRoom ? handlePinMessage : undefined}
                    onStarMessage={handleStarMessage}
                    highlightedMessageId={highlightedMessageId}
                    hasMore={hasMore}
                    loadingOlder={loadingOlder}
                    onLoadOlder={handleLoadOlder}
                  />
                  {serverNotice && (
                    <div role="status" className="mx-4 mb-1 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                      {serverNotice}
                    </div>
                  )}
                  <MessageInput
                    onSend={handleSendMessage}
                    onTyping={handleTyping}
                    onStopTyping={handleStopTyping}
                    disabled={!roomId && !activeUser}
                    mentionUsers={mentionUsers}
                    externalFile={droppedFile}
                    onClearExternalFile={() => setDroppedFile(null)}
                  />
                </>
              )}
            </div>

            {/* Slide-out Starred Messages Panel */}
            {showStarred && (
              <StarredPanel
                onClose={() => setShowStarred(false)}
                onUnstar={handleStarMessage}
                onJumpToMessage={jumpToMessage}
                currentRoomId={activeRoom ? roomId : null}
                currentUser={user}
              />
            )}

            {/* Slide-out Thread Panel */}
            {activeThreadMessage && (
              <ThreadPanel
                parentMessage={activeThreadMessage}
                onClose={() => setActiveThreadMessage(null)}
                currentUser={user}
                onSendFailed={showNotice}
              />
            )}
          </div>
        </div>
      </div>

      {/* Room Members & Settings Modal */}
      {roomModalTab && activeRoom && (
        <RoomManageModal
          room={activeRoom}
          currentUser={user}
          onlineUsers={onlineUsersInRoom}
          initialTab={roomModalTab}
          onClose={() => setRoomModalTab(null)}
          onRoomUpdated={(updated) => {
            setActiveRoom(updated);
            setRooms((prev) => prev.map((r) => (r._id === updated._id ? updated : r)));
          }}
          onRoomDeleted={(deletedId) => {
            setRooms((prev) => prev.filter((r) => r._id !== deletedId));
            setActiveRoom(null);
            navigate('/lobby');
          }}
          onLeaveRoom={async () => {
            const leavingId = activeRoom._id;
            try {
              await api.post(`/rooms/${leavingId}/leave`);
            } catch (err) {
              console.error('Failed to leave room:', err);
            }
            const socket = getSocket();
            if (socket) socket.emit('leave_room');
            setRooms((prev) => prev.map((r) => (r._id === leavingId ? { ...r, hasAccess: !r.isPrivate } : r)));
            setActiveRoom(null);
            navigate('/lobby');
          }}
        />
      )}
      {/* WebRTC 1-on-1 Audio/Video Call Window */}
      {callSession && (
        <VideoCallModal
          callSession={callSession}
          onClose={() => setCallSession(null)}
        />
      )}
    </div>
  );
}
