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
  [/^Bạn đang ở phòng này/, 'You are in this room in another tab or device.'],
  [/^Máy chủ gặp lỗi/, 'The server hit an error. Try again.'],
  [/^Máy chủ vừa cập nhật/, 'The game was just updated. Reload the page to join.'],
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

const ACCOUNT_EN: Record<string, string> = {
  WEAK_PASSWORD: 'That password is too easy to guess or contains your username. Choose another.',
  INVALID_CREDENTIALS: 'Wrong username or password.',
  ACCOUNT_LOCKED: 'This account is locked.',
  GAME_CLOSED: 'The game is closed for now. Playing against bots still works.',
  TOO_MANY_ACCOUNTS: 'Too many new accounts from this network today. You can still play as a guest.',
  USERNAME_TAKEN: 'That username is taken. Choose another or sign in.',
  INVALID_USERNAME: 'Username must be 3–32 characters (letters, numbers, _, ., - or @).',
  INVALID_PASSWORD: 'Password must be 6–128 characters.',
  INVALID_DISPLAY_NAME: 'Display name: 2–40 characters, not posing as GM or system.',
  CODE_EXPIRED: 'That temporary code has expired. Ask the game owner for a new one.',
  RATE_LIMITED: 'Too many tries. Wait a minute.',
  CONFLICT: 'The password was just changed somewhere else.',
  ACCOUNT_NOT_FOUND: 'Account not found.',
};

type AccountRefusal = { code?: string; error?: string; retryAfterSec?: number; otherDevice?: boolean } | null;

/** The account forms: Vietnamese shows the server's line, English its own by code. */
export function accountError(lang: Language, data: AccountRefusal, fallback: string): string {
  if (lang === 'vi') return data?.error || fallback;
  if (data?.code === 'TOO_MANY_ATTEMPTS') {
    const other = data.otherDevice ? ', or use a device that has signed in before' : '';
    return `Too many wrong tries. Try again in ${Math.ceil((data.retryAfterSec ?? 60) / 60)} min${other}.`;
  }
  // The same code answers a one-time sign-in code: its own rule is that the new password differs from it.
  if (data?.code === 'INVALID_PASSWORD' && data.error?.includes('mã tạm')) return 'Use 6 or more characters, not the temporary code.';
  return ACCOUNT_EN[data?.code || ''] || fallback;
}
