'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { io, type Socket } from 'socket.io-client';
import {
  Clock,
  Download,
  Eraser,
  Mic,
  MicOff,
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
  const { user, notify } = useApp();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);

  const [color, setColor] = useState('#10b981');
  const [brushWidth, setBrushWidth] = useState(3);
  const [eraser, setEraser] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [peerConnected, setPeerConnected] = useState(false);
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

  useEffect(() => {
    if (!bookingId || !user) return;

    webApi
      .get<{
        booking: { bookingCode: string; subject: { name: string }; teacher: { user: { name: string } } };
      }>(`/api/v1/bookings/${bookingId}`)
      .then((res) => {
        setBookingTitle(`${res.booking.subject.name} (${res.booking.bookingCode})`);
      })
      .catch(() => undefined);

    webApi
      .get<{
        messages: Array<{ id: string; content: string; sender: { name: string; role: string } }>;
      }>(`/api/v1/bookings/${bookingId}/messages`)
      .then((res) => setMessages(res.messages))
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
          if (localVideoRef.current) localVideoRef.current.srcObject = stream;
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        })
        .catch(() => {
          // Graceful fallback when no camera/mic hardware is attached
        });
    }

    socket.on('connect', () => {
      socket.emit('classroom:join', bookingId);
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
    };
  }, [bookingId, user]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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
    const stream = localVideoRef.current?.srcObject as MediaStream | null;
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

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-5 py-3">
        <div>
          <h1 className="font-bold text-white">{bookingTitle}</h1>
          <p className="text-xs text-slate-400">
            {peerConnected ? 'Peer connected • Live sync active' : 'Waiting for peer to join room...'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-xl">
            <Clock className="h-4 w-4" /> {mins}:{secs}
          </span>
          <button
            type="button"
            onClick={() => toggleMedia('audio')}
            className={`p-2.5 rounded-xl ${micOn ? 'bg-slate-800 text-white' : 'bg-rose-500 text-white'}`}
          >
            {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => toggleMedia('video')}
            className={`p-2.5 rounded-xl ${camOn ? 'bg-slate-800 text-white' : 'bg-rose-500 text-white'}`}
          >
            {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* COLLABORATIVE WHITEBOARD */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {['#10b981', '#f59e0b', '#38bdf8', '#f43f5e', '#ffffff'].map((c) => (
                <button
                  key={c}
                  type="button"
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
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-semibold text-slate-200 inline-flex items-center gap-1"
              >
                <Download className="h-3.5 w-3.5" /> Export PNG
              </button>
              <button
                type="button"
                onClick={clearBoard}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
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
            className="w-full h-[460px] rounded-xl bg-slate-950 border border-slate-800 cursor-crosshair touch-none"
          />
        </div>

        {/* VIDEO + CHAT SIDEBAR */}
        <div className="lg:col-span-4 space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
            <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 aspect-video">
              <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
              <span className="absolute bottom-2 left-2 text-[10px] font-bold bg-black/60 px-2 py-0.5 rounded">
                Remote Peer
              </span>
            </div>
            <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 aspect-video">
              <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
              <span className="absolute bottom-2 left-2 text-[10px] font-bold bg-black/60 px-2 py-0.5 rounded">
                You ({user?.name ?? 'Guest'})
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-bold">Classroom Chat</h3>
            <div className="h-44 overflow-y-auto space-y-2 text-xs">
              {messages.map((m) => (
                <div key={m.id} className="rounded-lg bg-slate-950 p-2">
                  <span className="font-bold text-emerald-400">{m.sender.name}: </span>
                  <span>{m.content}</span>
                </div>
              ))}
            </div>
            <form onSubmit={sendChat} className="flex gap-2">
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Type message..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs outline-none"
              />
              <button type="submit" className="px-3 py-2 rounded-xl bg-emerald-500 text-white">
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
