import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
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
import TypingIndicator from '../components/TypingIndicator';
import Icon from '../components/Icon';
import { btn, pill, segment, alert } from '../ui/styles';
import { playSentSound, playReceivedSound, playMentionSound } from '../utils/sounds';
import { getSocket, getSocketStatus, onSocketStatus } from '../socket';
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
  const [connectionStatus, setConnectionStatus] = useState(getSocketStatus);
  useEffect(() => onSocketStatus(setConnectionStatus), []);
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
          const n = new Notification(title, { body, icon: '/favicon.svg' });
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

  const headerBtn = (active) =>
    `inline-flex items-center gap-1.5 h-8 px-gutter-md rounded border text-label-md transition-colors duration-state-change cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      active
        ? 'bg-primary-container text-on-primary-container border-brand-indigo/40'
        : 'bg-surface-container/60 text-on-surface-variant border-outline-variant/70 hover:text-on-surface hover:bg-surface-container'
    }`;

  const chatEnabled = view !== 'whiteboard' && (roomId || activeUser);
  const dragHandlers = {
    onDragEnter: (e) => {
      if (!chatEnabled) return;
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDraggingFile(true);
      }
    },
    onDragOver: (e) => {
      if (chatEnabled && e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    },
    onDragLeave: (e) => {
      if (!chatEnabled) return;
      e.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) setIsDraggingFile(false);
    },
    onDrop: (e) => {
      if (!chatEnabled) return;
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) setDroppedFile(file);
    },
  };

  const activeDmOnline = activeUser ? Object.values(onlineUsers).flat().some((u) => u.userId === activeUser._id) : false;

  return (
    <div className="h-screen flex bg-surface overflow-hidden">
      {/* Mobile drawer backdrop */}
      {isMobileSidebarOpen && (
        <div onClick={() => setIsMobileSidebarOpen(false)} className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden" aria-hidden="true" />
      )}

      {/* Sidebar (drawer on mobile) */}
      <div
        className={`fixed inset-y-0 left-0 z-50 md:static md:z-auto transition-transform duration-surface-enter ease-surface-enter flex flex-col h-full ${
          isMobileSidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full md:translate-x-0'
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
          onSelectUser={(u) => {
            handleSelectUser(u);
            setIsMobileSidebarOpen(false);
          }}
          onRoomCreated={(room) => {
            handleRoomCreated(room);
            setIsMobileSidebarOpen(false);
          }}
          onlineUsers={onlineUsers}
          unreadCounts={unreadCounts}
          connectionStatus={connectionStatus}
        />
      </div>

      {/* Main column */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <header className="h-14 shrink-0 px-gutter-md md:px-gutter-xl flex items-center justify-between gap-gutter-sm md:gap-gutter-md bg-surface-container/80 backdrop-blur-md border-b border-outline-variant/60">
          <div className="flex-1 flex items-center gap-gutter-sm min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen((prev) => !prev)}
              className="md:hidden inline-flex items-center justify-center w-8 h-8 -ml-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
              aria-label="Toggle channels sidebar"
            >
              <Icon name="menu" className="w-5 h-5" />
            </button>
            {activeRoom ? (
              <div className="min-w-0">
                <h1 className="flex items-center gap-1.5 text-title-md text-on-surface">
                  <Icon name={activeRoom.isPrivate ? 'lock' : 'hash'} className="w-4 h-4 text-brand-indigo" />
                  <span className="truncate">{activeRoom.name}</span>
                </h1>
                {activeRoom.description && <p className="hidden sm:block text-label-md text-on-surface-variant truncate">{activeRoom.description}</p>}
              </div>
            ) : activeUser ? (
              <div className="flex items-center gap-gutter-md min-w-0">
                <Avatar user={activeUser} size="lg" online={activeDmOnline} />
                <div className="min-w-0">
                  <h1 className="text-title-md text-on-surface truncate">@{activeUser.username}</h1>
                  <p className="text-label-md text-on-surface-variant">Private 1-on-1 Direct Message</p>
                </div>
              </div>
            ) : (
              <h1 className="text-title-md text-on-surface-variant">Pick a room or a person</h1>
            )}
          </div>

          {activeRoom ? (
            <div className="flex items-center gap-1 sm:gap-gutter-sm shrink-0">
              <div className={segment.wrap} role="group" aria-label="View">
                <button type="button" onClick={() => setView('chat')} aria-pressed={view === 'chat'} className={`${segment.item} max-sm:px-gutter-sm ${view === 'chat' ? segment.on : segment.off}`} aria-label="Chat" title="Chat">
                  <Icon name="message-square" className="w-4 h-4 sm:hidden" />
                  <span className="hidden sm:inline">Chat</span>
                </button>
                <button type="button" onClick={() => setView('whiteboard')} aria-pressed={view === 'whiteboard'} className={`${segment.item} max-sm:px-gutter-sm ${view === 'whiteboard' ? segment.on : segment.off}`} aria-label="Whiteboard" title="Whiteboard">
                  <Icon name="pencil" className="w-4 h-4 sm:hidden" />
                  <span className="hidden sm:inline">Whiteboard</span>
                </button>
              </div>
              <button type="button" onClick={() => setShowStarred((s) => !s)} className={`${headerBtn(showStarred)} max-sm:border-transparent max-sm:bg-transparent max-sm:px-gutter-sm`} title="View your starred messages" aria-label="Starred messages" aria-pressed={showStarred}>
                <Icon name="star" className="w-4 h-4" filled={showStarred} />
                <span className="hidden lg:inline">Starred</span>
              </button>
              <button type="button" onClick={() => setShowSearch((s) => !s)} className={`${headerBtn(showSearch)} max-sm:border-transparent max-sm:bg-transparent max-sm:px-gutter-sm`} title="Search messages" aria-label="Search messages" aria-pressed={showSearch}>
                <Icon name="search" className="w-4 h-4" />
                <span className="hidden lg:inline">Search</span>
              </button>
              {onlineUsersInRoom.length > 0 && (
                <button type="button" onClick={() => setRoomModalTab('members')} className={`${pill.online} py-1 hover:brightness-110 cursor-pointer`} title="View room members">
                  <span className="w-1.5 h-1.5 rounded-full bg-online" aria-hidden="true" />
                  {onlineUsersInRoom.length}<span className="hidden sm:inline"> online</span>
                </button>
              )}
              <button type="button" onClick={() => setRoomModalTab('settings')} className={btn.icon} title="Room members & settings" aria-label="Room members & settings">
                <Icon name="settings" className="w-[18px] h-[18px]" />
              </button>
            </div>
          ) : activeUser ? (
            <div className="flex items-center gap-gutter-sm shrink-0">
              <button type="button" onClick={() => setCallSession({ mode: 'outgoing', peer: activeUser, callType: 'audio' })} disabled={Boolean(callSession)} className={headerBtn(false)} title="Start voice call">
                <Icon name="phone" className="w-4 h-4" />
                <span className="hidden sm:inline">Call</span>
              </button>
              <button type="button" onClick={() => setCallSession({ mode: 'outgoing', peer: activeUser, callType: 'video' })} disabled={Boolean(callSession)} className={headerBtn(false)} title="Start video call">
                <Icon name="video" className="w-4 h-4" />
                <span className="hidden sm:inline">Video</span>
              </button>
              <button type="button" onClick={() => setShowStarred((s) => !s)} className={headerBtn(showStarred)} title="View your starred messages" aria-pressed={showStarred}>
                <Icon name="star" className="w-4 h-4" filled={showStarred} />
                <span className="hidden sm:inline">Starred</span>
              </button>
            </div>
          ) : null}
        </header>

        <div className="flex-1 flex overflow-hidden relative">
          <div className="flex-1 flex flex-col overflow-hidden relative min-w-0" {...dragHandlers}>
            {isDraggingFile && (
              <div className="absolute inset-3 z-40 rounded-lg border-2 border-dashed border-brand-indigo bg-surface/90 backdrop-blur-md flex flex-col items-center justify-center gap-gutter-sm pointer-events-none animate-surface-enter">
                <div className="w-12 h-12 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center">
                  <Icon name="paperclip" className="w-6 h-6" />
                </div>
                <p className="text-title-md text-on-surface">Drop file to attach</p>
                <p className="text-body-sm text-on-surface-variant">Images, audio, PDFs and documents up to 10 MB</p>
              </div>
            )}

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
              <Whiteboard roomId={roomId} canClear={String(activeRoom.createdBy?._id || activeRoom.createdBy) === String(user?._id)} onlineUsers={onlineUsersInRoom} />
            ) : (
              <>
                {activeRoom && <PinnedMessagesBar pinnedMessages={pinnedMessages} onJumpToMessage={jumpToMessage} onUnpinMessage={handlePinMessage} />}
                <MessageList
                  messages={messages}
                  loading={loadingMsgs}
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
                <div className="shrink-0 px-gutter-lg md:px-gutter-xl pb-gutter-lg flex flex-col gap-gutter-xs">
                  <TypingIndicator users={typingUsers} />
                  {serverNotice && (
                    <div role="status" className={`${alert.warning} py-1.5`}>
                      <Icon name="clock" className="w-4 h-4 text-warning" />
                      <span>{serverNotice}</span>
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
                    placeholder={activeUser ? `Message @${activeUser.username}…` : undefined}
                  />
                </div>
              </>
            )}
          </div>

          {showStarred && (
            <StarredPanel
              onClose={() => setShowStarred(false)}
              onUnstar={handleStarMessage}
              onJumpToMessage={jumpToMessage}
              currentRoomId={activeRoom ? roomId : null}
              currentUser={user}
            />
          )}

          {activeThreadMessage && (
            <ThreadPanel parentMessage={activeThreadMessage} onClose={() => setActiveThreadMessage(null)} currentUser={user} onSendFailed={showNotice} />
          )}
        </div>
      </div>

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
      {callSession && <VideoCallModal callSession={callSession} onClose={() => setCallSession(null)} />}
    </div>
  );
}
