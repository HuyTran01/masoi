import type { Language } from '../types/game';

/**
 * The server speaks Vietnamese only: its refusals are put into English here, where they reach the screen.
 * A line without a rule of its own still never shows an English player Vietnamese.
 */
export const SERVER_TEXT_RULES: Array<[RegExp, string]> = [
  [/^Không tìm thấy phòng (\S+)\./, 'Room $1 not found. It may be closed, or the code is wrong.'],
  [/^Phòng (\S+) đã bắt đầu/, 'Room $1 has already started. Pick another room.'],
  [/^Phòng (\S+) đã đủ \S+ khách từ cùng một mạng/, 'Room $1 has too many guests from your network.'],
  [/^Phòng (\S+) đã đủ (\S+) người/, 'Room $1 is full ($2 players).'],
  [/^Phòng (\S+) không nhận khách/, 'Room $1 takes no guests from this network. Sign in to join.'],
  [/^Phòng (\S+) đã bị hủy/, 'Room $1 closed: no players left.'],
  [/^Phòng đã bị hủy/, 'The room was closed because everyone left.'],
  [/^Phòng này đã bị hủy|^Phòng không tồn tại/, 'This room is closed or does not exist.'],
  [/^Phòng đã hết thời gian chờ/, 'The room waited too long and closed.'],
  [/^Ván đấu đã tự động hủy/, 'Match cancelled: every player disconnected.'],
  [/^Phòng đã đủ chỗ/, 'The room is full.'],
  [/^Phòng đang bận/, 'The room is busy, please try again.'],
  [/^Chủ phòng đã mời bạn ra/, 'The host removed you from the room.'],
  [/^Bạn đã mất ghế/, 'You lost your seat: offline too long.'],
  [/^Bạn (không còn ở|chưa tham gia) phòng này/, 'You are not in this room.'],
  [/^Người chơi này đang hoạt động/, 'You are in this room in another tab or device.'],
  [/^Người chơi không (còn|có) trong phòng/, 'That player is not in the room.'],
  [/^Mã phòng không hợp lệ/, 'Invalid room code (3 characters or more).'],
  [/^Mã phòng này đang được dùng/, 'That room code is in use. Try another.'],
  [/^Nhập sai mã phòng/, 'Too many wrong codes. Try again in a few minutes.'],
  [/^Game đang tạm đóng/, 'The game is closed for now. Playing against bots still works.'],
  [/^Bạn tạo phòng quá nhanh/, 'Too many new rooms. Try again in a few minutes.'],
  [/^Máy chủ đang bận/, 'Server busy, try again in a few minutes.'],
  [/^Quá nhiều (yêu cầu|kết nối)/, 'Too many requests. Try again in a few minutes.'],
  [/^(Phiên đăng nhập|Cần đăng nhập lại)/, 'Please sign in again.'],
  [/quá nhanh/, 'Too fast, wait a moment.'],
  [/^Cần tối thiểu 4 người/, 'At least 4 players needed.'],
  [/khi ván đấu đang diễn ra/, 'Not possible while a match is running.'],
];

export function serverText(text: string, lang: Language | undefined): string {
  if (lang !== 'en') return text;
  for (const [rule, en] of SERVER_TEXT_RULES) {
    const hit = rule.exec(text);
    if (hit) return en.replace(/\$(\d)/g, (_, i) => hit[Number(i)]);
  }
  return /[À-ỹĐđ]/.test(text) ? 'That did not work. Please try again.' : text;
}
