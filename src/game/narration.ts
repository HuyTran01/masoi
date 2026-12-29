// The Vietnamese lines the narrator reads. Each one is a recorded file under public/voice (scripts/voice/record.py);
// lines are joined only at sentence ends, and a name never opens its sentence (the voice drops its tone there).
import type { RoleId } from '../types/game';
import { FIND_ONLY, shortRoleName } from '../utils/gmRoles';

export const NARRATION = {
  dawn: 'Trời đã sáng rồi! Mời cả làng mở mắt dậy.',
  peaceful: 'Đêm qua là một đêm bình yên, không có ai thiệt mạng cả!',
  bloody: 'Một đêm đẫm máu vừa trôi qua.',
  noSurvivors: 'Ngôi làng không còn ai sống sót.',
  discuss: 'Mời mọi người bắt đầu thảo luận.',
  voteOver: 'Hết giờ bỏ phiếu!',
  tie: 'Số phiếu bị hòa nên hôm nay không có ai bị treo cổ.',
  noHanging: 'Hôm nay không có ai bị treo cổ.',
  sleep: 'Trời đã tối, mời cả làng nhắm mắt đi ngủ.',
  quietDawn: 'Hôm nay không ai chết thì ván hòa.',
  quietDusk: 'Hai ngày đêm liền chưa ai chết. Thêm một ngày đêm nữa là hòa.',
  draw: 'Ba ngày đêm liền không ai chết, ván đấu hòa.',
  roleList: 'Ván này có những vai sau.',
} as const;

export const MAX_SEATS = 20;
export const survivorsLine = (n: number) => (n > 0 ? `Ngôi làng còn ${n} người sống sót.` : NARRATION.noSurvivors);

export const NAME_LINES = {
  death: (name: string) => `Đêm qua, thật đáng buồn, ${name} đã không qua khỏi.`,
  also: (name: string) => `Và cả ${name} nữa.`,
  hanged: (name: string) => `Cả làng đã đưa ${name} lên giá treo cổ.`,
};
export const seatCall = (seat: number) => `người ngồi ghế số ${seat}`;

/** The moderator's table: the sentence read out for each night call. */
export const GM_CALLS = {
  doppelganger: 'Nhân Bản thức dậy, chọn một người làm hình mẫu.',
  cupid: 'Cupid thức dậy, chọn hai người làm tình nhân.',
  bodyguard: 'Bảo Vệ thức dậy, chọn một người để che chở đêm nay.',
  hunter: 'Thợ Săn thức dậy, chỉ một người để ghim đạn, hoặc lắc đầu.',
  werewolf: 'Ma Sói thức dậy, cùng chọn một người để cắn.',
  witch: 'Phù Thủy thức dậy. Cứu người này không? Có đầu độc ai không?',
  witchNoPoison: 'Phù Thủy thức dậy. Cứu người này không?',
  seer: 'Tiên Tri thức dậy, chọn một người để soi.',
};
/** A seat-finding call of the first night (real cards). */
export const wakeCall = (roleName: string) => `${roleName} thức dậy.`;

/** "2 Ma Sói." of the role list. ponytail: three or more of one special role is left to the device's voice. */
export const roleCountLine = (n: number, role: RoleId) => `${n} ${shortRoleName(role, 'vi')}.`;
export const roleCountMax = (role: RoleId) => (role === 'werewolf' || role === 'villager' ? MAX_SEATS : 2);

/** Every line without a player's name, except the role callouts (ROLE_CALLOUT_LINES). */
export const fixedNarration = (roles: readonly RoleId[]): string[] => [
  ...Object.values(NARRATION),
  ...Array.from({ length: MAX_SEATS }, (_, i) => survivorsLine(i + 1)),
  ...Object.values(GM_CALLS),
  ...FIND_ONLY.map((id) => wakeCall(shortRoleName(id, 'vi'))),
  ...roles.flatMap((id) => Array.from({ length: roleCountMax(id) }, (_, i) => roleCountLine(i + 1, id))),
];

/** The file of a line: named by its words, so adding lines renames nothing. A re-recording needs a new folder. */
export function clipUrl(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text.normalize('NFC'))) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return `/voice/v1/${h.toString(16).padStart(8, '0')}.mp3`;
}

/**
 * A narration cut into its recorded lines, names turned into what the table calls them; null when any part of it
 * is not recorded (another build's wording), and the device's own voice reads it instead.
 */
export function narrationClips(
  text: string,
  fixed: ReadonlySet<string>,
  victims: ReadonlyArray<{ name: string; seatNumber: number }> = [],
  call: (seat: number) => string = seatCall,
): string[] | null {
  let rest = text.replace(/\u00a0/g, ' ').trim();
  const roles = /^Ván này có (\d[^.]*)\.$/.exec(rest);
  if (roles) {
    const items = roles[1].split(', ').map((item) => `${item}.`);
    return items.every((c) => fixed.has(c)) ? [NARRATION.roleList, ...items] : null;
  }
  const out: string[] = [];
  const left = [...victims];
  const lines = [...fixed].sort((a, b) => b.length - a.length);
  while (rest) {
    const line = lines.find((l) => rest.startsWith(l));
    if (line) {
      out.push(line);
      rest = rest.slice(line.length).trimStart();
      continue;
    }
    let found = false;
    for (const say of Object.values(NAME_LINES)) {
      const i = left.findIndex((v) => rest.startsWith(say(v.name)));
      if (i < 0) continue;
      const [v] = left.splice(i, 1);
      out.push(say(call(v.seatNumber)));
      rest = rest.slice(say(v.name).length).trimStart();
      found = true;
      break;
    }
    if (!found) return null;
  }
  return out.length ? out : null;
}
