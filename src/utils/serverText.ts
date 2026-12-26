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
  [/^Phòng này đã bị hủy|^Phòng không tồn tại/, 'This room is closed or does not exist.'],
  [/^Phòng (\S+) đã bị hủy/, 'Room $1 closed: no players left.'],
  [/^Phòng đã bị hủy/, 'The room was closed because everyone left.'],
  [/^Phòng đã hết thời gian chờ/, 'The room waited too long and closed.'],
  [/^Ván đấu đã tự động hủy/, 'Match cancelled: every player disconnected.'],
  [/^Phòng đã đủ chỗ/, 'The room is full.'],
  [/^Phòng đang bận/, 'The room is busy, please try again.'],
  [/^Chủ phòng đã mời bạn ra/, 'The host removed you from the room.'],
  [/^Bạn đã mất ghế/, 'You lost your seat: offline too long.'],
  [/^Bạn (không còn ở|chưa tham gia) phòng này/, 'You are not in this room.'],
  [/^Bạn đang ở phòng này/, 'You are in this room in another tab or on another device.'],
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
  [/^Mã người chơi không hợp lệ/, 'Invalid player id.'],
  [/^Chỉ Chủ phòng mới/, 'Only the host can do that.'],
  [/^Chủ phòng không thể tự kick/, 'The host cannot remove themselves.'],
  [/^Ván đấu hiện tại chưa kết thúc/, 'This match is not over yet.'],
  [/^Chỉ đổi được phòng riêng/, 'The private setting changes only while waiting.'],
  [/^Phòng chưa vào ván/, 'The match has not started.'],
  [/^Nội dung tin nhắn trống/, 'The message is empty.'],
  [/^Kênh Sói chỉ dành/, 'Wolf chat is for living wolves only.'],
  [/^Bạn đã thành Hồn Ma — không thể gửi/, 'You are a Ghost and cannot write in the main chat.'],
  [/^Ban đêm người sống/, 'The living cannot chat openly at night.'],
  [/^Chỉ có thể ném đạo cụ vào Ban Ngày/, 'Props can be thrown only by day.'],
  [/^Bạn đã thành Hồn Ma — không thể ném/, 'Ghosts cannot throw props at the living.'],
  [/^Chỉ có thể ném đạo cụ vào người chơi/, 'Throw only at another living player.'],
  [/^Đạo cụ này đã được ném/, 'That prop was already thrown.'],
  [/^Ban đêm không thể dùng biểu cảm/, 'No emotes at night.'],
  [/^Hồn Ma không thể dùng biểu cảm/, 'Ghosts cannot use emotes.'],
  [/^Biểu cảm này đã được gửi/, 'That emote was already sent.'],
  [/^(Ban đêm không đồng bộ|Người đang ngồi yên)/, 'Movement is not shared right now.'],
  [/^Mục tiêu bỏ phiếu không hợp lệ/, 'Invalid vote target.'],
  [/^Chỉ Quản Trò (sở hữu|tạo) phòng/, 'Only the Game Master of this room can do that.'],
  [/^Chưa tham gia kênh voice/, 'You are not in the voice channel.'],
  [/^Kênh này chỉ nghe/, 'This channel is listen only.'],
  [/^Kênh voice đã thay đổi/, 'The voice channel changed or is locked.'],
  [/^Ban đêm dân làng không thể dùng voice/, 'Villagers cannot use voice at night.'],
  [/^Sai mã phòng/, 'Wrong room code.'],
  [/^Thiếu (thông tin người chơi|userId|tham số userId|mã người chơi)/, 'Player details are missing. Reload the page.'],
  [/^Mã xác thực người chơi/, 'This device could not be verified. Reload the page.'],
  [/^Tên đăng nhập này đã tồn tại/, 'That username is taken. Choose another or sign in.'],
  [/^Tài khoản đang bị khóa/, 'This account is locked.'],
  [/^Cần xác thực tài khoản/, 'Please sign in to do that.'],
  [/^Tài khoản không tồn tại/, 'Account not found.'],
  [/^Có quá nhiều lần nhập sai/, 'Too many wrong tries. Try again later.'],
  [/^Sai mật khẩu hiện tại quá nhiều/, 'Too many wrong passwords. You were signed out.'],
  [/^Mật khẩu này quá dễ đoán/, 'That password is too easy to guess. Choose another.'],
  [/^Mã người chơi này thuộc về/, 'This player id belongs to another browser.'],
  [/^Đường dẫn không hợp lệ/, 'Invalid link.'],
  [/^Tên đăng nhập phải/, 'Username must be 3–32 characters (letters, numbers, _, ., - or @).'],
  [/^Mật khẩu phải có/, 'Password must be 6–128 characters.'],
  [/^Tên hiển thị phải/, 'Display name: 2–40 characters, not posing as GM or system.'],
  [/^Hôm nay đã tạo quá nhiều/, 'Too many new accounts from this network. Play as a guest.'],
  [/^Vui lòng nhập đầy đủ/, 'Enter your username and password.'],
  [/^Mã tạm đã hết hạn/, 'That temporary code expired. Ask the game owner for a new one.'],
  [/^Đặt mật khẩu mới để vào/, 'Set a new password to sign in.'],
  [/^Mật khẩu mới cần ít nhất 6 ký tự và khác mã/, 'Use 6 or more characters, not the temporary code.'],
  [/^Tài khoản hoặc mật khẩu/, 'Wrong username or password.'],
  [/^Tài khoản này đăng nhập bằng Google/, 'This account signs in with Google.'],
  [/^Mật khẩu hiện tại không đúng/, 'The current password is wrong.'],
  [/^Mật khẩu mới cần ít nhất/, 'The new password needs 6 or more characters.'],
  [/^Mật khẩu mới phải khác/, 'The new password must differ from the old one.'],
  [/^Mật khẩu vừa được đổi/, 'The password was just changed somewhere else.'],
  [/^(Thiếu thông tin đăng nhập Google|Đăng nhập Google thất bại)/, 'Google sign-in failed. Try again.'],
  [/^Không thể tạo tài khoản/, 'Could not create the account. Try again.'],
  [/^Bạn cần đăng nhập/, 'Please sign in to edit your profile.'],
  [/^Bạn không có quyền chỉnh sửa tài khoản/, 'You cannot edit somebody else’s account.'],
  [/^Không tìm thấy tài khoản/, 'Account not found.'],
  [/^Mã bạn bè không hợp lệ/, 'Invalid friend code.'],
  [/^Không tìm thấy phòng Quản Trò/, 'GM room not found. Check the code with your Game Master.'],
  [/^Phòng Quản Trò không tồn tại/, 'GM room not found. Check the code with your Game Master.'],
  [/^Quản trò đã gỡ máy này khỏi ghế (\S+?)\./, 'The Game Master removed this device from seat $1.'],
  [/^Vui lòng nhập tên của bạn/, 'Enter your name before joining.'],
  [/^Ghế này đang được sử dụng/, 'This seat is in use by another session.'],
  [/^Đang có quá nhiều lời xin/, 'Too many requests are waiting. Try again later.'],
  [/^Mã phòng Quản Trò không hợp lệ/, 'Invalid GM room code (3 characters or more).'],
  [/^Thiếu mã định danh Quản Trò/, 'The Game Master id is missing. Reload the page.'],
  [/^Ván đang diễn ra — không thể đặt lại/, 'The match is running and cannot be reset.'],
  [/^Đang có quá nhiều phòng Quản Trò/, 'Too many GM rooms right now. Try again later.'],
  [/^Cần Quản trò nhận lại/, 'The Game Master has to let this device back in.'],
  [/^Mạng này đã giữ (\S+) ghế/, 'This network already holds $1 seats here.'],
  [/^Ghế bạn chọn không tồn tại/, 'That seat does not exist.'],
  [/^Ghế này đã có người khác/, 'That seat is already taken.'],
  [/^Ván đấu đã bắt đầu — không thể nhận/, 'The match already started, no new seats.'],
  [/^Ván đấu đã bắt đầu — không thể tự/, 'The match already started, roles cannot change.'],
  [/^Phòng này đang chia bài ảo/, 'The app deals the cards here. Only the Game Master sets roles.'],
  [/^Vai trò không hợp lệ/, 'Invalid role.'],
  [/^Bạn chưa tham gia ghế nào/, 'You hold no seat in this room.'],
  [/^Ván đấu đang diễn ra — không thể rời/, 'The match is running, you cannot leave your seat.'],
  [/^Hiện không phải pha Ban Đêm/, 'It is not night now.'],
  [/^Không có lượt đêm nào/, 'No night turn is open.'],
  [/^Bạn đã tử trận/, 'The dead cannot act at night.'],
  [/^Hiện chưa đến lượt vai trò/, 'It is not your role’s turn yet.'],
  [/^Bạn đã xác nhận lượt đêm/, 'You already confirmed this night turn.'],
  [/^Không phải lượt Ma Sói/, 'It is not the wolves’ turn.'],
  [/^Mục tiêu cắn (thứ 2 )?không hợp lệ/, 'Invalid bite target.'],
  [/^Đàn Sói không ở trạng thái/, 'The pack is not in a two-target frenzy.'],
  [/^Hai mục tiêu cắn/, 'The two bite targets must differ.'],
  [/^Không phải lượt Bảo Vệ/, 'It is not the Bodyguard’s turn.'],
  [/^Mục tiêu bảo vệ không hợp lệ/, 'Invalid player to protect.'],
  [/^Không thể bảo vệ cùng một người/, 'You cannot protect the same player two nights in a row.'],
  [/^Không phải lượt Thợ Săn/, 'It is not the Hunter’s turn.'],
  [/^Quyền năng Thợ Săn/, 'The Hunter’s power is sealed.'],
  [/^Thợ Săn không thể tự ghim/, 'The Hunter cannot mark themselves.'],
  [/^Mục tiêu ghim đạn không hợp lệ/, 'Invalid player to mark.'],
  [/^Không phải lượt Tiên Tri/, 'It is not the Seer’s turn.'],
  [/^Bạn đã soi 1 người/, 'You already checked somebody tonight.'],
  [/^Hãy chọn 1 người chơi khác còn sống để soi/, 'Pick another living player to check.'],
  [/^Mục tiêu Tiên Tri không hợp lệ/, 'Invalid player to check.'],
  [/^Không phải lượt Phù Thủy/, 'It is not the Witch’s turn.'],
  [/^Bạn đã dùng Bình Cứu/, 'The heal potion is used up or sealed.'],
  [/^Người này không phải nạn nhân/, 'The wolves are not killing this player tonight.'],
  [/^Không thể vừa Cứu vừa Độc/, 'You cannot heal and poison the same player in one night.'],
  [/^Bạn đã dùng Bình Độc/, 'The poison is used up or sealed.'],
  [/^Đêm đầu chưa dùng được/, 'No poison on the first night.'],
  [/^Phù Thủy không thể tự đầu độc/, 'The Witch cannot poison themselves.'],
  [/^Mục tiêu đầu độc không hợp lệ/, 'Invalid player to poison.'],
  [/^Cupid chỉ ghép đôi/, 'Cupid matches only on night 1.'],
  [/^Hãy chọn 2 người chơi khác nhau/, 'Pick two different players.'],
  [/^Cả 2 Tình Nhân/, 'Both Lovers must be alive.'],
  [/^Nhân Bản chỉ chọn/, 'The Doppelgänger picks a model only on night 1.'],
  [/^(Hãy chọn 1 người chơi khác làm hình mẫu|Hình mẫu không hợp lệ)/, 'Pick another player as your model.'],
  [/^Hành động (đêm )?không (được )?hỗ trợ/, 'That action is not supported.'],
  [/^Chỉ có thể xác nhận sẵn sàng/, 'You can be ready to vote only during the day talk.'],
  [/^Chỉ người chơi còn sống mới có thể xác nhận/, 'Only living players can be ready to vote.'],
  [/^Hiện chưa đến pha Bỏ Phiếu/, 'It is not time to vote yet.'],
  [/^Phiếu đã khóa/, 'Your vote is locked.'],
  [/^Chỉ người chơi còn sống mới có thể bỏ phiếu/, 'Only living players can vote.'],
  [/^Không thể tự bỏ phiếu/, 'You cannot vote for yourself.'],
  [/^Chế độ Online không cho phép/, 'Online, the host cannot skip another player’s turn.'],
  [/^Phòng hoặc máy chủ đã đầy/, 'Room or server is full, try again in a few minutes.'],
  [/^Máy chủ miễn phí đã hết lượt/, 'The free server is used up for today. Online is back at 07:00 Vietnam time.'],
  [/^Hành động phản hồi không hợp lệ/, 'Invalid reply.'],
  [/^Đạo cụ hoặc mục tiêu/, 'Invalid prop or target.'],
  [/^Biểu cảm không hợp lệ/, 'Invalid emote.'],
  [/^Loại hành động đêm/, 'Invalid night action.'],
  [/quá nhanh/, 'Too fast, wait a moment.'],
  [/^Chưa gửi được lời mời/, 'The invite was not sent.'],
  [/^Cần tối thiểu 4 người/, 'At least 4 players needed.'],
  [/khi ván đấu đang diễn ra/, 'Not possible while a match is running.'],
];

export type NoteKind = 'quiet' | 'asis';

/** Mid-match, nobody needs telling: the moment just passed, a resend of what had already arrived, or nothing they did. */
const QUIET = [
  /^Chỉ có thể xác nhận sẵn sàng/,
  /^Hiện chưa đến pha Bỏ Phiếu|^Phiếu đã khóa|^Phòng chưa vào ván/,
  /^Hiện không phải pha Ban Đêm|^Không có lượt đêm nào|^Hiện chưa đến lượt vai trò|^Không phải lượt /,
  /^Bạn đã xác nhận lượt đêm|^Bạn đã soi 1 người|^(Cupid chỉ ghép đôi|Nhân Bản chỉ chọn)/,
  /^Chỉ có thể ném đạo cụ vào Ban Ngày|^Ban đêm không thể dùng biểu cảm|đã được (ném|gửi) rồi/,
  // the player died or the target did a moment ago: the screen already shows it
  /^Chỉ người chơi còn sống mới có thể|^Bạn đã tử trận|^Bạn đã thành Hồn Ma — không thể ném|^Hồn Ma không thể dùng|^Chỉ có thể ném đạo cụ vào người chơi/,
  // our own plumbing and reconnecting
  /^Bạn chưa tham gia phòng này|^(Ban đêm không đồng bộ|Người đang ngồi yên)|^Invalid JSON/,
];
/** Name no press and ask something of the player, whatever their role: said as they are, at night too. */
const ASIS = /^(Máy chủ đang bận|Thao tác quá nhanh|Máy chủ vừa cập nhật|Bạn đang ở phòng này|Phiên đăng nhập|Cần đăng nhập lại)/;

/** Read from the server's own (Vietnamese) words, before they are put into English. */
export const noteKind = (text: string): NoteKind | undefined =>
  QUIET.some((rule) => rule.test(text)) ? 'quiet' : ASIS.test(text) ? 'asis' : undefined;

/**
 * The line a running Online match puts beside the buttons for an error, or '' for none. At night it names no action:
 * somebody looking over a shoulder must not learn what was pressed. (A server limit has its own notice.)
 */
export function matchNote(e: { message: string; code?: string; chatId?: string; note?: NoteKind }, night: boolean, lang: Language): string {
  if (e.note === 'quiet' || e.code === 'SERVER_FULL' || e.code === 'QUOTA_EXCEEDED') return '';
  if (!night || (e.note === 'asis' && !e.chatId)) return `⚠️ ${e.message}`;
  return lang === 'vi' ? '⚠️ Chưa gửi được, thử lại sau giây lát.' : '⚠️ Not sent, try again in a moment.';
}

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
  QUOTA_EXCEEDED: 'The server has reached today’s limit. Please try again tomorrow.',
  BUSY: 'The server is busy. Try again in a few minutes.',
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
  return ACCOUNT_EN[data?.code || ''] || (data?.error ? serverText(data.error, 'en') : fallback);
}
