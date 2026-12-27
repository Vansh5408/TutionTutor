import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { maskContactDetails } from '@tutorpulse/shared';
import { allowedCorsOrigins } from '../config/env.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { prisma } from '../lib/prisma.js';
import { COOKIE_NAMES } from '../middleware/auth.js';

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map((pair) => {
      const idx = pair.indexOf('=');
      if (idx === -1) return [pair.trim(), ''];
      return [
        pair.slice(0, idx).trim(),
        decodeURIComponent(pair.slice(idx + 1).trim()),
      ];
    }),
  );
}

export function attachSocketGateway(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedCorsOrigins,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers.cookie);
      const token =
        (socket.handshake.auth?.token as string | undefined) ??
        cookies[COOKIE_NAMES.accessToken];

      if (!token) {
        return next(new Error('Unauthorized'));
      }

      const claims = await verifyAccessToken(token);
      socket.data.user = claims;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as { sub: string; role: string; name: string };

    socket.on('classroom:join', async (bookingId: string) => {
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: { student: true, teacher: true },
      });

      if (!booking) {
        socket.emit('classroom:error', { message: 'Booking not found' });
        return;
      }

      const allowed =
        booking.student.userId === user.sub ||
        booking.teacher.userId === user.sub ||
        user.role === 'ADMIN';

      if (!allowed) {
        socket.emit('classroom:error', { message: 'Access denied' });
        return;
      }

      const room = `classroom:${booking.id}`;
      await socket.join(room);
      socket.to(room).emit('classroom:peer-joined', {
        userId: user.sub,
        name: user.name,
        role: user.role,
      });
    });

    socket.on(
      'classroom:chat',
      async (payload: { bookingId: string; content: string }) => {
        const booking = await prisma.booking.findUnique({
          where: { id: payload.bookingId },
          include: { student: true, teacher: true },
        });
        if (!booking) return;

        const allowed =
          booking.student.userId === user.sub ||
          booking.teacher.userId === user.sub ||
          user.role === 'ADMIN';
        if (!allowed) return;

        const allowContacts = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(
          booking.status,
        );
        const { sanitized, wasMasked } = maskContactDetails(
          payload.content.slice(0, 1500),
          allowContacts,
        );

        const saved = await prisma.classroomMessage.create({
          data: {
            bookingId: booking.id,
            senderId: user.sub,
            content: sanitized,
            wasMasked,
          },
          include: { sender: { select: { id: true, name: true, role: true } } },
        });

        io.to(`classroom:${booking.id}`).emit('classroom:chat', saved);
      },
    );

    socket.on('whiteboard:draw', (payload: { bookingId: string; stroke: unknown }) => {
      socket.to(`classroom:${payload.bookingId}`).emit('whiteboard:draw', payload.stroke);
    });

    socket.on('whiteboard:clear', (payload: { bookingId: string }) => {
      socket.to(`classroom:${payload.bookingId}`).emit('whiteboard:clear');
    });

    socket.on('webrtc:offer', (payload: { bookingId: string; offer: unknown }) => {
      socket.to(`classroom:${payload.bookingId}`).emit('webrtc:offer', {
        from: user.sub,
        offer: payload.offer,
      });
    });

    socket.on('webrtc:answer', (payload: { bookingId: string; answer: unknown }) => {
      socket.to(`classroom:${payload.bookingId}`).emit('webrtc:answer', {
        from: user.sub,
        answer: payload.answer,
      });
    });

    socket.on(
      'webrtc:ice-candidate',
      (payload: { bookingId: string; candidate: unknown }) => {
        socket
          .to(`classroom:${payload.bookingId}`)
          .emit('webrtc:ice-candidate', {
            from: user.sub,
            candidate: payload.candidate,
          });
      },
    );
  });

  return io;
}
