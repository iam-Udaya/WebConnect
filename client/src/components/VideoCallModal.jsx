import { useState, useEffect, useRef, useCallback } from 'react';
import Avatar from './Avatar';
import Icon from './Icon';
import { getSocket } from '../socket';
import { loadRtcConfig } from '../utils/rtc';

export default function VideoCallModal({
  callSession, // { mode: 'outgoing' | 'incoming', peer: { _id, username, avatar }, callType: 'audio' | 'video', offer? }
  onClose,
}) {
  const [status, setStatus] = useState(
    callSession.mode === 'incoming' ? 'incoming' : 'calling'
  );
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(callSession.callType === 'audio');
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [duration, setDuration] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const timerRef = useRef(null);

  const peerId = callSession.peer?._id;

  const cleanupMediaAndPC = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  }, []);

  const createPeerConnection = useCallback((rtcConfig) => {
    const pc = new RTCPeerConnection(rtcConfig);
    const socket = getSocket();

    pc.onicecandidate = (event) => {
      if (event.candidate && socket && peerId) {
        socket.emit('call_ice_candidate', {
          recipientId: peerId,
          candidate: event.candidate,
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('connected');
      } else if (
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'failed'
      ) {
        setStatus('ended');
        setTimeout(onClose, 1200);
      }
    };

    pcRef.current = pc;
    return pc;
  }, [peerId, onClose]);

  const flushPendingCandidates = async (pc) => {
    while (pendingCandidatesRef.current.length > 0) {
      const candidate = pendingCandidatesRef.current.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidate
      }
    }
  };

  // Start call duration timer when connected
  useEffect(() => {
    if (status === 'connected') {
      timerRef.current = setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status]);

  // Initiate outgoing call on mount if mode === 'outgoing'
  useEffect(() => {
    if (callSession.mode !== 'outgoing') return;
    let cancelled = false;

    const startOutgoing = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callSession.callType === 'video',
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }

        const pc = createPeerConnection(await loadRtcConfig());
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const socket = getSocket();
        if (socket && peerId) {
          socket.emit('call_user', {
            recipientId: peerId,
            offer,
            callType: callSession.callType,
          });
        }
      } catch (err) {
        setErrorMsg(err.message || 'Could not access camera/microphone');
        setStatus('ended');
      }
    };

    startOutgoing();
    return () => {
      cancelled = true;
    };
  }, [callSession.mode, callSession.callType, createPeerConnection, peerId]);

  // Socket signaling listeners for the active call
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleAnswered = async ({ from, answer }) => {
      if (from !== peerId || !pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
        await flushPendingCandidates(pcRef.current);
        setStatus('connected');
      } catch (err) {
        setErrorMsg(err.message || 'Failed to establish connection');
      }
    };

    const handleIceCandidate = async ({ from, candidate }) => {
      if (from !== peerId || !candidate) return;
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore
        }
      } else {
        pendingCandidatesRef.current.push(candidate);
      }
    };

    const handleRejected = ({ from, reason }) => {
      if (from !== peerId) return;
      setErrorMsg(reason === 'busy' ? 'They are on another call' : 'Call declined');
      setStatus('ended');
      cleanupMediaAndPC();
      setTimeout(onClose, 1200);
    };

    const handleEnded = ({ from }) => {
      if (from !== peerId) return;
      setStatus('ended');
      cleanupMediaAndPC();
      setTimeout(onClose, 800);
    };

    socket.on('call_answered', handleAnswered);
    socket.on('call_ice_candidate', handleIceCandidate);
    socket.on('call_rejected', handleRejected);
    socket.on('call_ended', handleEnded);

    return () => {
      socket.off('call_answered', handleAnswered);
      socket.off('call_ice_candidate', handleIceCandidate);
      socket.off('call_rejected', handleRejected);
      socket.off('call_ended', handleEnded);
    };
  }, [peerId, cleanupMediaAndPC, onClose]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupMediaAndPC();
    };
  }, [cleanupMediaAndPC]);

  const handleAcceptIncoming = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callSession.callType === 'video',
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const pc = createPeerConnection(await loadRtcConfig());
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(callSession.offer));
      await flushPendingCandidates(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const socket = getSocket();
      if (socket && peerId) {
        socket.emit('call_answer', { recipientId: peerId, answer });
      }
      setStatus('connected');
    } catch (err) {
      setErrorMsg(err.message || 'Could not access camera/microphone');
      setStatus('ended');
    }
  };

  const handleDeclineIncoming = () => {
    const socket = getSocket();
    if (socket && peerId) {
      socket.emit('call_reject', { recipientId: peerId });
    }
    cleanupMediaAndPC();
    onClose();
  };

  const handleEndCall = () => {
    const socket = getSocket();
    if (socket && peerId) {
      socket.emit('call_end', { recipientId: peerId });
    }
    cleanupMediaAndPC();
    onClose();
  };

  const toggleMute = () => {
    const audioTrack = localStreamRef.current?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsMuted(!audioTrack.enabled);
    }
  };

  const toggleCamera = () => {
    const videoTrack = localStreamRef.current?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsCameraOff(!videoTrack.enabled);
    }
  };

  const stopScreenShare = async () => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    const camTrack = localStreamRef.current?.getVideoTracks()[0];
    const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
    if (sender && camTrack) {
      await sender.replaceTrack(camTrack);
    }
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    setIsScreenSharing(false);
  };

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      await stopScreenShare();
      return;
    }

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      screenStreamRef.current = screenStream;

      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(screenTrack);
      } else if (pcRef.current) {
        pcRef.current.addTrack(screenTrack, screenStream);
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = screenStream;
      }

      screenTrack.onended = () => {
        stopScreenShare();
      };
      setIsScreenSharing(true);
    } catch {
      // User cancelled screen share prompt
    }
  };

  const formatDuration = (secs) => {
    const m = Math.floor(secs / 60)
      .toString()
      .padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const ctrl = (active, danger) =>
    `inline-flex items-center justify-center w-10 h-10 rounded-full transition-colors duration-state-change cursor-pointer ${
      danger
        ? 'bg-error text-on-error hover:bg-danger'
        : active
        ? 'bg-on-surface text-surface'
        : 'bg-surface-high text-on-surface hover:bg-outline-variant'
    }`;

  // ── Incoming Call Modal ────────────────────────────────────
  if (status === 'incoming') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-gutter-lg bg-black/60 backdrop-blur-sm">
        <div role="alertdialog" aria-label={`Incoming call from ${callSession.peer?.username}`} className="w-full max-w-xs rounded-lg bg-surface-container border border-outline-variant/60 shadow-2xl p-gutter-xl text-center flex flex-col gap-gutter-lg animate-surface-enter">
          <div className="flex flex-col items-center gap-gutter-md">
            <div className="relative">
              <Avatar user={callSession.peer} size="xl" />
              <span className="absolute inset-0 rounded-full border-2 border-online animate-ping opacity-60" />
            </div>
            <div>
              <h3 className="text-headline-md text-on-surface">@{callSession.peer?.username}</h3>
              <p className="text-body-sm text-on-surface-variant">Incoming {callSession.callType === 'video' ? 'video' : 'voice'} call…</p>
            </div>
          </div>
          <div className="flex items-center justify-center gap-gutter-md">
            <button type="button" onClick={handleDeclineIncoming} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded bg-error text-on-error hover:bg-danger text-label-lg cursor-pointer">
              <Icon name="phone-off" className="w-4 h-4" /> Decline
            </button>
            <button type="button" onClick={handleAcceptIncoming} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded bg-emerald-600 text-white hover:bg-online text-label-lg cursor-pointer">
              <Icon name={callSession.callType === 'video' ? 'video' : 'phone'} className="w-4 h-4" /> Accept
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Floating Active / Outgoing Call Window ─────────────────
  return (
    <div
      role="dialog"
      aria-label={`Call with ${callSession.peer?.username}`}
      className={`fixed z-50 rounded-lg bg-surface-container border border-outline-variant/60 shadow-2xl overflow-hidden flex flex-col animate-surface-enter ${
        isExpanded ? 'inset-gutter-lg md:inset-section' : 'bottom-gutter-lg right-gutter-lg w-80 sm:w-96'
      }`}
    >
      <div className="h-11 px-gutter-md flex items-center justify-between border-b border-outline-variant/60">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <span className={`w-2 h-2 rounded-full ${status === 'connected' ? 'bg-online' : 'bg-warning animate-pulse'}`} aria-hidden="true" />
          <span className="text-label-lg text-on-surface truncate">@{callSession.peer?.username}</span>
          <span className="text-mono-sm font-mono text-on-surface-variant tabular-nums">
            {status === 'connected' ? formatDuration(duration) : status === 'ended' ? 'Ended' : 'Calling…'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="inline-flex items-center justify-center w-7 h-7 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-high cursor-pointer"
          title={isExpanded ? 'Minimize' : 'Expand'}
          aria-label={isExpanded ? 'Minimize call window' : 'Expand call window'}
        >
          <Icon name={isExpanded ? 'arrow-down' : 'external-link'} className="w-4 h-4" />
        </button>
      </div>

      <div className={`relative bg-surface-lowest flex items-center justify-center ${isExpanded ? 'flex-1' : 'h-52'}`}>
        <video ref={remoteVideoRef} autoPlay playsInline className={`w-full h-full object-cover ${callSession.callType === 'audio' && !isScreenSharing ? 'hidden' : ''}`} />
        {(callSession.callType === 'audio' || status !== 'connected') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-gutter-sm bg-surface-lowest/80">
            <Avatar user={callSession.peer} size="xl" />
            <p className="text-body-sm text-on-surface-variant" role="status">
              {errorMsg || (status === 'connected' ? 'Voice connected' : 'Ringing…')}
            </p>
          </div>
        )}
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className={`absolute bottom-gutter-sm right-gutter-sm w-24 h-16 rounded object-cover border border-outline-variant shadow-lg bg-surface-container ${isCameraOff && !isScreenSharing ? 'hidden' : ''}`}
        />
      </div>

      <div className="px-gutter-md py-gutter-md border-t border-outline-variant/60 flex items-center justify-center gap-gutter-md">
        <button type="button" onClick={toggleMute} className={ctrl(isMuted)} title={isMuted ? 'Unmute' : 'Mute'} aria-pressed={isMuted} aria-label={isMuted ? 'Unmute' : 'Mute'}>
          <Icon name={isMuted ? 'mic-off' : 'mic'} className="w-[18px] h-[18px]" />
        </button>
        {callSession.callType === 'video' && (
          <button type="button" onClick={toggleCamera} className={ctrl(isCameraOff)} title={isCameraOff ? 'Turn camera on' : 'Turn camera off'} aria-pressed={isCameraOff} aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}>
            <Icon name={isCameraOff ? 'video-off' : 'video'} className="w-[18px] h-[18px]" />
          </button>
        )}
        <button type="button" onClick={toggleScreenShare} className={ctrl(isScreenSharing)} title="Share screen" aria-pressed={isScreenSharing} aria-label="Share screen">
          <Icon name="screen-share" className="w-[18px] h-[18px]" />
        </button>
        <button type="button" onClick={handleEndCall} className={`${ctrl(false, true)} w-12`} title="End call" aria-label="End call">
          <Icon name="phone-off" className="w-[18px] h-[18px]" />
        </button>
      </div>
    </div>
  );
}
