import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { UI_TEXT } from './i18n';
import { HUD } from './i18nHud';

test('the Vietnamese screen-reader labels of the seat stepper are Vietnamese', () => {
  assert.equal(UI_TEXT.vi.decreasePlayersAria, 'Giảm số người chơi');
  assert.equal(UI_TEXT.vi.increasePlayersAria, 'Tăng số người chơi');
});

test('the mic notice of the HTTP fallback names no technology', () => {
  for (const text of [UI_TEXT.vi.voiceHttpUnavailable, UI_TEXT.en.voiceHttpUnavailable]) assert.doesNotMatch(text, /HTTP|Voice chưa|server|máy chủ/);
});

test('the Mayor vote always counts twice, not only to break a tie', () => {
  assert.doesNotMatch(UI_TEXT.vi.mayorTooltip, /thế hòa/);
  assert.doesNotMatch(UI_TEXT.en.mayorTooltip, /tie/i);
});

test('one vote is singular and the vote list title is a sentence', () => {
  assert.equal(HUD.en.votes(1, 'An'), '1 vote: An');
  assert.equal(HUD.en.votes(2, 'An, Bo'), '2 votes: An, Bo');
  assert.equal(HUD.en.whoVoted, 'Who chose whom');
});

test('the Moderator screens have English for every refusal the server can answer them with', () => {
  const view = readFileSync('src/components/VirtualCardPlayerView.tsx', 'utf8');
  const map = view.slice(view.indexOf('const GM_ERR_EN'), view.indexOf('export const VirtualCardPlayerView'));
  for (const code of ['CODES_LOCKED', 'GAME_CLOSED', 'BUSY', 'ROOM_BUSY', 'QUOTA_EXCEEDED']) assert.match(map, new RegExp(`\\b${code}:`));
  assert.match(readFileSync('src/components/GMAssistantView.tsx', 'utf8'), /serverText\(data\.error, lang\)/);
});

const gone = (rules: Array<[string, RegExp]>) => rules.filter(([file, old]) => old.test(readFileSync(file, 'utf8'))).map(([file, old]) => `${file}: ${old}`);

test('the Solo notebook blames a tie on the tie, not on the blank votes', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /Không ai bị treo cổ \(\$\{tally\.abstainCount > 0 && !tally\.isTie \?/);
  assert.match(app, /No execution \(\$\{tally\.abstainCount > 0 && !tally\.isTie \?/);
});

test('one thing has one name on every screen', () => {
  assert.deepEqual(gone([
    ['src/App.tsx', /Quản Trò AI|AI Game Master/],
    ['src/components/GameOverModal.tsx', /Sổ tay|'Notes'|Cặp đôi/i],
    ['src/components/PauseModal.tsx', /N sổ tay|N notebook/],
    ['src/components/VirtualCardPlayerView.tsx', /'Chán Đời thắng'/],
    ['src/components/GMAssistantView.tsx', /'Doppelganger,/],
    ['src/components/gm/GmNight.tsx', /the Doppelganger /],
    ['src/components/SocialLoginModal.tsx', /[Tt]ên tài khoản phải|usernameLabel: 'Tên tài khoản'/],
    ['src/game/matchStory.ts', /The Doppelganger |Cặp đôi thắng/i],
    ['src/game/smartAI.ts', /Jester|Bách khoa vai trò|Role Encyclopedia/],
    ['src/game/roles.ts', /No Mark|No Target|moderator/i],
    ['src/game/rules.ts', /Moderator note|the Moderator /],
    ['src/game/autoGM.ts', /Khu Vực Ma|Ghost Area|Secret GM Tap|Ghost Soul|Ghosts chat/i],
    ['src/server/onlineMatchEngine.ts', /Secret GM Tap|Ghost Soul|Kênh Hồn Ma/i],
    ['src/App.tsx', /Secret GM Tap|Sổ tay suy luận|Deduction Notebook summary/i],
    ['src/components/gm/GmDay.tsx', /Moderator-only/i],
    ['src/server/apiRouter.ts', /tên tài khoản/i],
    ['src/game/agrouMechanics.ts', /📒 (Sổ tay|Notebook)/i],
    ['src/utils/i18n.ts', /Khu Vực Ma/],
  ]), []);
});

test('English lines are grammatical, singulars included', () => {
  assert.deepEqual(gone([
    ['src/components/MatchHistoryView.tsx', /isVi \? 'đêm' : 'nights'/],
    ['src/components/gm/Table.tsx', /vi \? ' phiếu' : ' votes'/],
    ['src/components/RoleCardModal.tsx', /read as villager/],
    ['src/App.tsx', /as your role copy model|arguer: [^}]*: 'mọi người' \}/],
    ['src/server/onlineMatchEngine.ts', /into hanging him/],
    ['src/game/roles.ts', /of broken heart|Awake on night|point to chosen player|for Bodyguard or clear suspect|support innocent theories/],
    ['src/game/matchStory.ts', /only the \$\{ROLES/],
    ['src/game/autoGM.ts', /seems the most composed|received no salvation/],
    ['src/components/story/giftWord.ts', /\{c\} fingers pointed|\{c\} người chỉ tay/],
  ]), []);
});

test('Vietnamese lines read like Vietnamese', () => {
  assert.deepEqual(gone([
    ['src/game/smartAI.ts', /Chắc chắn 1 trong 2|One of them is 100%|mất tôi đêm nay|losing me tonight|Tôi lên vai|\(Skip\)|cứ skip/],
    ['src/game/chatChannels.ts', /người dân đang nghi/],
    ['src/game/autoGM.ts', /bình yên — Không/],
    ['src/game/roles.ts', /Chỉ xuống|Sói chúa|trùng lặp|Phù thủy|già làng/],
    ['src/game/rules.ts', /hồi sinh an toàn|mục tiêu hình mẫu|quyên sinh chết|xuyên qua 2 mạng Già Làng/],
  ]), []);
});

test('screen readers hear the language on screen', () => {
  assert.match(readFileSync('src/components/RoomLobbyModal.tsx', 'utf8'), /aria-label=\{`\$\{cnt\} \$\{t\.lbSeats\}`\}/);
  assert.deepEqual(gone([['src/components/AvatarPreview3D.tsx', /title="Adventurer Preview"/]]), []);
});

test('the host is Chủ phòng everywhere, not Chủ Phòng', () => {
  assert.deepEqual(gone([['src/App.tsx', /Chủ Phòng mới/], ['src/components/RoomLobbyModal.tsx', /Chủ Phòng/], ['src/server/realtimeRooms.ts', /Chủ Phòng mới/]]), []);
});

test('the Moderator opens a table, not a board', () => {
  assert.equal(UI_TEXT.vi.lbCompanionStep1('GM-1'), '1. Quản Trò mở bàn GM-1 để gọi đêm.');
});

test('the Moderator table and the match tale say only what can happen', async () => {
  assert.deepEqual(gone([
    ['src/components/GMAssistantView.tsx', /tự nhập bài trên máy|self-pick on their phone/],
    ['src/utils/sound.ts', /đã giương cung|Kẻ nào hạ gục ta|Whoever strikes me down|Cứu ai hay giết ai|taste poison tonight/],
    ['src/game/matchStory.ts', /he hits the ground/],
  ]), []);
  const { roleSentence } = await import('./gmRoles');
  assert.match(roleSentence('en', ['werewolf', 'cursed', 'cursed', 'villager']), /2\sCursed(?!s)/);
});

test('one second and one villager are singular', () => {
  assert.deepEqual(gone([
    ['src/components/ui/MoonDial.tsx', /`\$\{s\} seconds left`/],
    ['src/game/autoGM.ts', /\$\{aliveCount\} villagers remain/],
  ]), []);
});

// Screen wiring with no unit seam: the source is what can be held here, gm-table-fixes.spec.ts plays the first one.
test('undoing the end of a night does not tell the Doppelganger news again in front of an awake village', () => {
  const gm = readFileSync('src/components/GMAssistantView.tsx', 'utf8');
  assert.match(gm, /story,\s*heirTold,\s*\}\);/, 'the undo snapshot keeps what had been told');
  assert.match(gm, /setHeirTold\(undoSnapshot\.heirTold \?\? ''\)/);
});

test('the other-tab notice, which shuts the mic, goes once this tab holds no room on the title', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /if \(shellState === 'title' && !lobbyRoomCode\) setRoomSuperseded\(false\);\s*\}, \[shellState, lobbyRoomCode\]\);/);
});
