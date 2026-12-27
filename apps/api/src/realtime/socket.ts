import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { maskContactDetails } from '@tutorpulse/shared';
import { allowedCorsOrigins, env } from '../config/env.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { prismaWrite } from '../lib/db.js';
import { createRedisClient } from '../lib/redis.js';
import { COOKIE_NAMES, getCachedAuthUser } from '../middleware/auth.js';

let socketRedisAdapterAttached = false;

export function isSocketRedisAdapterEnabled(): boolean {
  return socketRedisAdapterAttached;
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map((pair) => {
      const idx = pair.indexOf('=');
      if (idx === -1) return [pair.trim(), ''];
      const key = pair.slice(0, idx).trim();
      const rawVal = pair.slice(idx + 1).trim();
      try {
        return [key, decodeURIComponent(rawVal)];
      } catch {
        return [key, rawVal];
      }
    }),
  );
}

export function attachSocketGateway(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedCorsOrigins,
      credentials: true,
    },
    pingTimeout: 20_000,
    pingInterval: 25_000,
    maxHttpBufferSize: 1_000_000,
  });

  if (env.REDIS_URL) {
    try {
      const pubClient = createRedisClient('socket-pub');
      const subClient = createRedisClient('socket-sub');
      if (pubClient && subClient) {
        io.adapter(createAdapter(pubClient, subClient));
        socketRedisAdapterAttached = true;
      }
    } catch (err) {
      socketRedisAdapterAttached = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[socket] Failed to attach Redis adapter (${msg}); using local adapter.`);
    }
  } else {
    socketRedisAdapterAttached = false;
  }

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
      const cachedUser = await getCachedAuthUser(claims.sub);
      if (!cachedUser || cachedUser.status !== 'ACTIVE') {
        return next(new Error('Unauthorized'));
      }
      socket.data.user = {
        ...claims,
        role: cachedUser.role,
        name: cachedUser.name,
      };
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as { sub: string; role: string; name: string };

    const isJoinedRoom = (bookingId: unknown): bookingId is string =>
      typeof bookingId === 'string' &&
      bookingId.length > 0 &&
      socket.rooms.has(`classroom:${bookingId}`);

    socket.on('classroom:join', async (bookingId: string) => {
      try {
        if (typeof bookingId !== 'string' || !bookingId) {
          socket.emit('classroom:error', { message: 'Invalid booking ID' });
          return;
        }
        const booking = await prismaWrite.booking.findUnique({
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
      } catch {
        socket.emit('classroom:error', { message: 'Failed to join classroom' });
      }
    });

    socket.on(
      'classroom:chat',
      async (payload: { bookingId?: string; content?: string }) => {
        try {
          if (
            !payload?.bookingId ||
            typeof payload.content !== 'string' ||
            payload.content.trim().length === 0
          ) {
            return;
          }

          const booking = await prismaWrite.booking.findUnique({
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
            payload.content.trim().slice(0, 1500),
            allowContacts,
          );

          const saved = await prismaWrite.classroomMessage.create({
            data: {
              bookingId: booking.id,
              senderId: user.sub,
              content: sanitized,
              wasMasked,
            },
            include: { sender: { select: { id: true, name: true, role: true } } },
          });

          io.to(`classroom:${booking.id}`).emit('classroom:chat', saved);
        } catch {
          socket.emit('classroom:error', { message: 'Failed to send chat message' });
        }
      },
    );

    socket.on('whiteboard:draw', (payload: { bookingId?: string; stroke: unknown }) => {
      if (!isJoinedRoom(payload?.bookingId)) return;
      socket.to(`classroom:${payload.bookingId}`).emit('whiteboard:draw', payload.stroke);
    });

    socket.on('whiteboard:clear', (payload: { bookingId?: string }) => {
      if (!isJoinedRoom(payload?.bookingId)) return;
      socket.to(`classroom:${payload.bookingId}`).emit('whiteboard:clear');
    });

    socket.on('webrtc:offer', (payload: { bookingId?: string; offer: unknown }) => {
      if (!isJoinedRoom(payload?.bookingId)) return;
      socket.to(`classroom:${payload.bookingId}`).emit('webrtc:offer', {
        from: user.sub,
        offer: payload.offer,
      });
    });

    socket.on('webrtc:answer', (payload: { bookingId?: string; answer: unknown }) => {
      if (!isJoinedRoom(payload?.bookingId)) return;
      socket.to(`classroom:${payload.bookingId}`).emit('webrtc:answer', {
        from: user.sub,
        answer: payload.answer,
      });
    });

    socket.on(
      'webrtc:ice-candidate',
      (payload: { bookingId?: string; candidate: unknown }) => {
        if (!isJoinedRoom(payload?.bookingId)) return;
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
