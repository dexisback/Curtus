export type Participation = {
  roomId: string;
  socketId: string;
  camera: boolean;
  mic: boolean;
};

export type CameraResult = 'ok' | 'not_in_room' | 'camera_full';

/**
 * Who is in which room right now. Each user has at most one active session.
 * Held in memory so it can never outlive the sockets it describes.
 */
export class Presence {
  private readonly byUser = new Map<string, Participation>();

  get(userId: string): Participation | null {
    return this.byUser.get(userId) ?? null;
  }

  /** Makes this socket the user's session. Returns the session it replaced. */
  join(userId: string, roomId: string, socketId: string): Participation | null {
    const previous = this.get(userId);
    if (previous?.socketId === socketId && previous.roomId === roomId) {
      return null;
    }
    this.byUser.set(userId, { roomId, socketId, camera: false, mic: false });
    return previous;
  }

  /** Ends the session if this socket still owns it. */
  leave(userId: string, socketId: string): Participation | null {
    const current = this.get(userId);
    if (current?.socketId !== socketId) return null;
    this.byUser.delete(userId);
    return current;
  }

  /** Ends the user's session in a room, whichever socket holds it. */
  remove(userId: string, roomId: string): Participation | null {
    const current = this.get(userId);
    if (current?.roomId !== roomId) return null;
    this.byUser.delete(userId);
    return current;
  }

  removeRoom(roomId: string): void {
    for (const [userId, session] of this.byUser) {
      if (session.roomId === roomId) this.byUser.delete(userId);
    }
  }

  setCamera(
    userId: string,
    socketId: string,
    roomId: string,
    on: boolean,
    limit: number,
  ): CameraResult {
    const current = this.get(userId);
    if (current?.socketId !== socketId || current.roomId !== roomId) {
      return 'not_in_room';
    }
    if (on && !current.camera && this.room(roomId).cameras.size >= limit) {
      return 'camera_full';
    }
    current.camera = on;
    return 'ok';
  }

  setMic(
    userId: string,
    socketId: string,
    roomId: string,
    on: boolean,
  ): 'ok' | 'not_in_room' {
    const current = this.get(userId);
    if (current?.socketId !== socketId || current.roomId !== roomId) {
      return 'not_in_room';
    }
    current.mic = on;
    return 'ok';
  }

  room(roomId: string): {
    online: Set<string>;
    cameras: Set<string>;
    mics: Set<string>;
  } {
    const online = new Set<string>();
    const cameras = new Set<string>();
    const mics = new Set<string>();
    for (const [userId, session] of this.byUser) {
      if (session.roomId !== roomId) continue;
      online.add(userId);
      if (session.camera) cameras.add(userId);
      if (session.mic) mics.add(userId);
    }
    return { online, cameras, mics };
  }

  activeRoomCount(): number {
    return new Set([...this.byUser.values()].map((s) => s.roomId)).size;
  }
}
