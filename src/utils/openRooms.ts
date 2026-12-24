import type { OpenRoomSummary } from '../server/realtimeRooms';

type Counts = Pick<OpenRoomSummary, 'humanCount' | 'playerCount' | 'villageSize'>;

/** No chair left for a person. A bot gives its chair up, so bots do not fill a room. */
export const isFullRoom = (room: Counts): boolean => (room.humanCount ?? room.playerCount) >= room.villageSize;

/** The open-room list: rooms with a chair first, in the order they came. */
export const fullRoomsLast = <T extends Counts>(rooms: T[]): T[] => [...rooms].sort((a, b) => Number(isFullRoom(a)) - Number(isFullRoom(b)));
