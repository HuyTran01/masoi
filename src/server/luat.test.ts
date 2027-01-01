// Rules of the game a new player gets wrong, told to every head: only those its deck has, and nothing of who holds what.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBaseView, buildBotAiPrompt, type BotAiView } from '../game/botAi.ts';
import type { Player, RoleId } from '../types/game.ts';

const NAMES = ['Cu Tèo', 'Lan Anh', 'Minh Khôi', 'Ngọc Hân', 'Bảo Trâm', 'Quốc Huy'];
const seats = (roles: RoleId[]) => NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: roles[i], isAlive: true, isBot: i > 0 })) as unknown as Player[];
const ask = (roles: RoleId[]) => {
  const players = seats(roles);
  return buildBotAiPrompt({ ...buildBaseView('chat', 'vi', 2, players[0], players, []), turn: { why: 'free' }, deck: [...roles].sort() } as BotAiView).user;
};
const ALWAYS = [/Người đã chết không nói và không bỏ phiếu được nữa/, /Không ai đưa ra được bằng chứng về vai mình/];

test('a rule is printed when its role is in the deck, and not otherwise', () => {
  const full = ask(['villager', 'werewolf', 'seer', 'witch', 'bodyguard', 'hunter']);
  for (const re of ALWAYS) assert.match(full, re);
  assert.match(full, /kết quả soi chỉ người soi thấy/);
  assert.match(full, /một đêm có thể chết hơn một người \(bình độc, đạn Thợ Săn\)/);
  assert.match(full, /Người bị soi, được che, được cứu không được báo\./);
  const plain = ask(['villager', 'werewolf', 'villager', 'villager', 'villager', 'villager']);
  for (const re of ALWAYS) assert.match(plain, re);
  assert.doesNotMatch(plain, /kết quả soi|chết hơn một người|không được báo|bình độc|Thợ Săn|tình nhân|Sói Con/);
});

test('the same deck dealt to other seats reads the same: a rule names nobody', () => {
  const a = ask(['villager', 'werewolf', 'seer', 'witch', 'bodyguard', 'hunter']);
  const b = ask(['villager', 'hunter', 'bodyguard', 'werewolf', 'witch', 'seer']);
  assert.equal(a, b);
});
