import { useState, useEffect, useRef, useCallback } from 'react';
import Avatar from './Avatar';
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

  // ── Incoming Call Modal ────────────────────────────────────
  if (status === 'incoming') {
    return (
      <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl text-center space-y-5">
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              <Avatar user={callSession.peer} size="lg" />
              <span className="absolute inset-0 rounded-full border-2 border-emerald-400 animate-ping opacity-60" />
            </div>
            <div>
              <h3 className="text-white font-semibold text-lg">
                @{callSession.peer?.username}
              </h3>
              <p className="text-indigo-300 text-xs font-medium mt-0.5">
                Incoming {callSession.callType === 'video' ? 'Video' : 'Audio'} Call...
              </p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-4 pt-2">
            <button
              type="button"
              onClick={handleDeclineIncoming}
              className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shadow-lg shadow-red-600/30 transition-all"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={handleAcceptIncoming}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-600/30 transition-all"
            >
              Accept
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Floating Active / Outgoing Call Window ─────────────────
  return (
    <div
      className={`fixed z-50 bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl overflow-hidden flex flex-col transition-all ${
        isExpanded
          ? 'inset-4 md:inset-12'
          : 'bottom-4 right-4 w-80 sm:w-96'
      }`}
    >
      {/* Header */}
      <div className="px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full ${
              status === 'connected' ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
            }`}
          />
          <span className="text-xs font-semibold text-white truncate">
            @{callSession.peer?.username}
          </span>
          <span className="text-[11px] text-slate-400 font-mono">
            {status === 'connected'
              ? formatDuration(duration)
              : status === 'ended'
              ? 'Ended'
              : 'Calling...'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded-md hover:bg-slate-800"
          title={isExpanded ? 'Minimize' : 'Expand'}
        >
          {isExpanded ? '🗗' : '⛶'}
        </button>
      </div>

      {/* Video / Audio Stage */}
      <div
        className={`relative bg-slate-950 flex items-center justify-center ${
          isExpanded ? 'flex-1' : 'h-52'
        }`}
      >
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${
            callSession.callType === 'audio' && !isScreenSharing ? 'hidden' : ''
          }`}
        />

        {/* Audio-only / Calling Avatar Placeholder */}
        {(callSession.callType === 'audio' || status !== 'connected') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/70">
            <Avatar user={callSession.peer} size="lg" />
            <p className="text-xs text-slate-300 font-medium">
              {errorMsg || (status === 'connected' ? 'Voice Connected' : 'Ringing...')}
            </p>
          </div>
        )}

        {/* Local Picture-in-Picture Video */}
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className={`absolute bottom-2.5 right-2.5 w-24 h-16 rounded-xl object-cover border border-slate-700 shadow-lg bg-slate-900 ${
            isCameraOff && !isScreenSharing ? 'hidden' : ''
          }`}
        />
      </div>

      {/* Controls Bar */}
      <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={toggleMute}
          className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
            isMuted
              ? 'bg-red-500/20 border-red-500/40 text-red-300'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
          }`}
          title={isMuted ? 'Unmute' : 'Mute'}
        >
          {isMuted ? '🔇 Muted' : '🎤 Mic'}
        </button>

        {callSession.callType === 'video' && (
          <button
            type="button"
            onClick={toggleCamera}
            className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
              isCameraOff
                ? 'bg-red-500/20 border-red-500/40 text-red-300'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
            title={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
          >
            {isCameraOff ? '📷 Off' : '📹 Cam'}
          </button>
        )}

        <button
          type="button"
          onClick={toggleScreenShare}
          className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
            isScreenSharing
              ? 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
          }`}
          title="Share screen"
        >
          🖥️
        </button>

        <button
          type="button"
          onClick={handleEndCall}
          className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shadow-md shadow-red-600/30 transition-colors"
          title="End call"
        >
          End
        </button>
      </div>
    </div>
  );
}
