'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { io, type Socket } from 'socket.io-client';
import {
  ArrowLeft,
  Clock,
  Download,
  Eraser,
  Loader2,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PenTool,
  Send,
  Trash2,
  Video,
  VideoOff,
} from 'lucide-react';
import { API_BASE_URL, webApi } from '@/lib/api';
import { useApp } from '@/components/providers/AppProviders';

interface StrokeSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  width: number;
}

export default function LiveClassroomPage() {
  const { bookingId } = useParams<{ bookingId: string }>();
  const { user, loadingUser, notify } = useApp();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);

  const [color, setColor] = useState('#10b981');
  const [brushWidth, setBrushWidth] = useState(3);
  const [eraser, setEraser] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [peerConnected, setPeerConnected] = useState(false);
  const [socketStatus, setSocketStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [accessError, setAccessError] = useState<string | null>(null);
  const [bookingTitle, setBookingTitle] = useState('Live 1-on-1 Classroom');
  const [messages, setMessages] = useState<
    Array<{ id: string; content: string; sender: { name: string; role: string } }>
  >([]);
  const [chatText, setChatText] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const drawSegmentOnCanvas = (seg: StrokeSegment) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = seg.width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(seg.x0 * canvas.width, seg.y0 * canvas.height);
    ctx.lineTo(seg.x1 * canvas.width, seg.y1 * canvas.height);
    ctx.stroke();
  };

  const stopScreenShareInternal = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    const camTrack = localStreamRef.current?.getVideoTracks()[0] ?? null;
    const pc = pcRef.current;
    if (pc) {
      const videoSender =
        videoSenderRef.current ??
        pc.getSenders().find((s) => s.track?.kind === 'video') ??
        null;
      if (videoSender) {
        videoSenderRef.current = videoSender;
        void videoSender.replaceTrack(camTrack).catch(() => undefined);
      }
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    setScreenSharing(false);
  }, []);

  useEffect(() => {
    if (!bookingId || !user) return;
    setAccessError(null);

    webApi
      .get<{
        booking: { bookingCode: string; subject: { name: string }; teacher: { user: { name: string } } };
      }>(`/api/v1/bookings/${bookingId}`)
      .then((res) => {
        setBookingTitle(`${res.booking.subject.name} (${res.booking.bookingCode})`);
      })
      .catch((err) => {
        setAccessError(err instanceof Error ? err.message : 'Unable to access this classroom.');
      });

    webApi
      .get<{
        messages: Array<{ id: string; content: string; sender: { name: string; role: string } }>;
      }>(`/api/v1/bookings/${bookingId}/messages`)
      .then((res) => setMessages(res.messages ?? []))
      .catch(() => undefined);

    const socket = io(API_BASE_URL, { withCredentials: true });
    socketRef.current = socket;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
        setPeerConnected(true);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc:ice-candidate', {
          bookingId,
          candidate: event.candidate,
        });
      }
    };

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: true, audio: true })
        .then((stream) => {
          localStreamRef.current = stream;
          if (localVideoRef.current) localVideoRef.current.srcObject = stream;
          stream.getTracks().forEach((track) => {
            const sender = pc.addTrack(track, stream);
            if (track.kind === 'video') {
              videoSenderRef.current = sender;
            }
          });
        })
        .catch(() => {
          setCamOn(false);
          setMicOn(false);
        });
    }

    socket.on('connect', () => {
      setSocketStatus('connected');
      socket.emit('classroom:join', bookingId);
    });

    socket.on('connect_error', () => {
      setSocketStatus('error');
    });

    socket.on('classroom:error', (payload: { message?: string }) => {
      if (payload?.message) setAccessError(payload.message);
    });

    socket.on('classroom:peer-joined', async () => {
      setPeerConnected(true);
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc:offer', { bookingId, offer });
      } catch {
        // ignore negotiation race
      }
    });

    socket.on('webrtc:offer', async ({ offer }: { offer: RTCSessionDescriptionInit }) => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', { bookingId, answer });
      } catch {
        // ignore
      }
    });

    socket.on('webrtc:answer', async ({ answer }: { answer: RTCSessionDescriptionInit }) => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      } catch {
        // ignore
      }
    });

    socket.on(
      'webrtc:ice-candidate',
      async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // ignore
        }
      },
    );

    socket.on('whiteboard:draw', (seg: StrokeSegment) => {
      drawSegmentOnCanvas(seg);
    });

    socket.on('whiteboard:clear', () => {
      const c = canvasRef.current;
      const ctx = c?.getContext('2d');
      if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    });

    socket.on(
      'classroom:chat',
      (msg: { id: string; content: string; sender: { name: string; role: string } }) => {
        setMessages((prev) => [...prev, msg]);
      },
    );

    return () => {
      socket.disconnect();
      pc.close();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      screenStreamRef.current = null;
      videoSenderRef.current = null;
    };
  }, [bookingId, user]);

  const toggleScreenShare = async () => {
    if (screenSharing) {
      stopScreenShareInternal();
      notify('info', 'Screen sharing stopped.');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getDisplayMedia
    ) {
      notify('error', 'Screen sharing is not supported by this browser.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach((t) => t.stop());
        return;
      }

      screenStreamRef.current = displayStream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
      }

      const pc = pcRef.current;
      if (pc) {
        const videoSender =
          videoSenderRef.current ??
          pc.getSenders().find((s) => s.track?.kind === 'video') ??
          null;
        if (videoSender) {
          videoSenderRef.current = videoSender;
          await videoSender.replaceTrack(screenTrack);
        } else {
          videoSenderRef.current = pc.addTrack(screenTrack, displayStream);
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            socketRef.current?.emit('webrtc:offer', { bookingId, offer });
          } catch {
            // peer not connected yet
          }
        }
      }

      screenTrack.onended = () => {
        stopScreenShareInternal();
      };

      setScreenSharing(true);
      notify('success', 'Screen sharing active!');
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        notify('info', 'Screen share cancelled.');
      } else {
        notify('error', 'Could not start screen sharing.');
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    drawingRef.current = true;
    lastPosRef.current = {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPosRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x1 = (e.clientX - rect.left) / rect.width;
    const y1 = (e.clientY - rect.top) / rect.height;

    const seg: StrokeSegment = {
      x0: lastPosRef.current.x,
      y0: lastPosRef.current.y,
      x1,
      y1,
      color: eraser ? '#020617' : color,
      width: eraser ? 18 : brushWidth,
    };

    drawSegmentOnCanvas(seg);
    socketRef.current?.emit('whiteboard:draw', { bookingId, stroke: seg });
    lastPosRef.current = { x: x1, y: y1 };
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPosRef.current = null;
  };

  const clearBoard = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    socketRef.current?.emit('whiteboard:clear', { bookingId });
  };

  const exportBoardPng = () => {
    const c = canvasRef.current;
    if (!c) return;
    const url = c.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `whiteboard-${bookingId}.png`;
    a.click();
    notify('success', 'Whiteboard snapshot exported!');
  };

  const toggleMedia = (kind: 'audio' | 'video') => {
    const stream = localStreamRef.current;
    if (stream) {
      for (const track of kind === 'audio' ? stream.getAudioTracks() : stream.getVideoTracks()) {
        track.enabled = !track.enabled;
      }
    }
    if (kind === 'audio') setMicOn((v) => !v);
    else setCamOn((v) => !v);
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    socketRef.current?.emit('classroom:chat', {
      bookingId,
      content: chatText.trim(),
    });
    setChatText('');
  };

  if (loadingUser) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 space-y-4 animate-pulse">
        <div className="h-16 rounded-2xl border border-slate-800 bg-slate-900" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 h-[460px] rounded-2xl border border-slate-800 bg-slate-950" />
          <div className="lg:col-span-4 space-y-4">
            <div className="aspect-video rounded-2xl border border-slate-800 bg-slate-900" />
            <div className="h-44 rounded-2xl border border-slate-800 bg-slate-900" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          Sign In to Enter Live Classroom
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Only the booking&apos;s Student, Teacher, or an Admin can join this encrypted room.
        </p>
        <Link
          href="/login"
          className="inline-block px-6 py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm"
        >
          Sign In
        </Link>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-rose-500">Classroom Access Error</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">{accessError}</p>
        <Link
          href={user.role === 'TEACHER' ? '/teacher' : user.role === 'ADMIN' ? '/admin' : '/student'}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Portal
        </Link>
      </div>
    );
  }

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const backPortal = user.role === 'TEACHER' ? '/teacher' : user.role === 'ADMIN' ? '/admin' : '/student';

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 text-slate-100 px-5 py-3 shadow-lg">
        <div className="flex items-center gap-3">
          <Link
            href={backPortal}
            aria-label="Exit classroom"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-bold text-white">{bookingTitle}</h1>
            <p className="text-xs text-slate-400">
              {socketStatus === 'error'
                ? 'Connection issue • Check API server'
                : peerConnected
                  ? 'Peer connected • Live sync active'
                  : 'Waiting for peer to join room...'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-xl">
            <Clock className="h-4 w-4" /> {mins}:{secs}
          </span>
          <button
            type="button"
            onClick={() => toggleMedia('audio')}
            title={micOn ? 'Mute microphone' : 'Unmute microphone'}
            aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
            className={`p-2.5 rounded-xl transition-colors ${
              micOn ? 'bg-slate-800 hover:bg-slate-700 text-white' : 'bg-rose-500 text-white'
            }`}
          >
            {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => toggleMedia('video')}
            title={camOn ? 'Turn off camera' : 'Turn on camera'}
            aria-label={camOn ? 'Turn off camera' : 'Turn on camera'}
            className={`p-2.5 rounded-xl transition-colors ${
              camOn ? 'bg-slate-800 hover:bg-slate-700 text-white' : 'bg-rose-500 text-white'
            }`}
          >
            {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => void toggleScreenShare()}
            title={screenSharing ? 'Stop screen share' : 'Share screen'}
            aria-label={screenSharing ? 'Stop screen share' : 'Share screen'}
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors ${
              screenSharing
                ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            {screenSharing ? (
              <>
                <MonitorOff className="h-4 w-4" /> Stop Share
              </>
            ) : (
              <>
                <MonitorUp className="h-4 w-4" /> Share Screen
              </>
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* COLLABORATIVE WHITEBOARD */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-slate-950 text-slate-100 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {['#10b981', '#f59e0b', '#38bdf8', '#f43f5e', '#ffffff'].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Pen color ${c}`}
                  onClick={() => {
                    setEraser(false);
                    setColor(c);
                  }}
                  style={{ backgroundColor: c }}
                  className={`h-6 w-6 rounded-full border-2 ${
                    !eraser && color === c ? 'border-white scale-110' : 'border-transparent'
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => setEraser(false)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                  !eraser ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" /> Pen
              </button>
              <button
                type="button"
                onClick={() => setEraser(true)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                  eraser ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                }`}
              >
                <Eraser className="h-3.5 w-3.5" /> Eraser
              </button>
              <input
                type="range"
                aria-label="Brush width"
                min={1}
                max={10}
                value={brushWidth}
                onChange={(e) => setBrushWidth(Number(e.target.value))}
                className="w-20 accent-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={exportBoardPng}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-1"
              >
                <Download className="h-3.5 w-3.5" /> Export PNG
              </button>
              <button
                type="button"
                onClick={clearBoard}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </button>
            </div>
          </div>

          <canvas
            ref={canvasRef}
            width={960}
            height={540}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="w-full h-[380px] sm:h-[460px] rounded-xl bg-slate-950 border border-slate-800 cursor-crosshair touch-none"
          />
        </div>

        {/* VIDEO + CHAT SIDEBAR */}
        <div className="lg:col-span-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 aspect-video">
              <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
              <span className="absolute bottom-2 left-2 text-[10px] font-bold bg-black/70 text-white px-2 py-0.5 rounded">
                Remote Peer
              </span>
            </div>
            <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 aspect-video">
              <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
              <span className="absolute bottom-2 left-2 text-[10px] font-bold bg-black/70 text-white px-2 py-0.5 rounded">
                {screenSharing ? `Screen Share (${user.name})` : `You (${user.name})`}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 text-slate-100 p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">Classroom Chat</h3>
            <div className="h-44 overflow-y-auto space-y-2 text-xs">
              {messages.length === 0 ? (
                <p className="text-slate-400 text-center py-8">No classroom chat messages yet.</p>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="rounded-lg bg-slate-950 p-2 text-slate-200">
                    <span className="font-bold text-emerald-400">{m.sender.name}: </span>
                    <span>{m.content}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendChat} className="flex gap-2">
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Type message..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-400 outline-none"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
