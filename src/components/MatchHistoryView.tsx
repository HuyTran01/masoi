import { RoleArt } from './art/RoleArt';
import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Language } from '../types/game';
import { loadHistory } from '../utils/storage';
import { ROLES } from '../game/roles';
import { MENU_TEXT } from '../utils/i18nMenu';
import { useApi } from '../utils/account';
import { mergeHistory, sideResult } from '../utils/matchHistory';
import type { MatchHistoryRecord } from '../server/socialStore';
import type { UserProfileData } from './SocialLoginModal';
import { Button } from './ui/Button';

export const MatchHistoryView: React.FC<{ lang: Language; currentUser: UserProfileData }> = ({ lang, currentUser }) => {
  const isVi = lang === 'vi';
  // Not `winDraw` ("nobody survived"): a quiet draw leaves people standing.
  const drawText = isVi ? 'Hòa' : 'Draw';
  const tx = MENU_TEXT[lang];
  const { data, failed, loading, retry } = useApi<{ ok: boolean; records: MatchHistoryRecord[] }>(
    `/api/matches/history?userId=${encodeURIComponent(currentUser.id)}&limit=50`
  );
  // New records store ISO. Older ones hold a localized string: re-parsing a vi-VN one swaps day and month, so print it as is.
  const fmtDate = (raw: string | number) => {
    const d = new Date(typeof raw === 'number' || /^\d{4}-/.test(raw) ? raw : NaN);
    return Number.isNaN(d.getTime()) ? String(raw) : d.toLocaleString(isVi ? 'vi-VN' : 'en-US');
  };
  const items = mergeHistory(loadHistory(), data?.records ?? [], currentUser.id);
  const elo = (delta: number) => (
    <span className={`ml-2 tabular-nums ${delta >= 0 ? 'text-calm' : 'text-danger'}`}>
      {delta >= 0 ? `+${delta}` : delta} ELO
    </span>
  );

  return (
    <div className="space-y-2">
      {loading && <p role="status" className="py-2 text-caption text-fg-muted">{tx.loading}</p>}
      {failed && (
        <div role="alert" data-testid="match-history-error" className="py-2 space-y-2">
          <p className="text-body font-bold text-danger">{tx.onlineHistoryFailed}</p>
          <Button onClick={retry}>{tx.retry}</Button>
        </div>
      )}
      {data && items.length === 0 && (
        <>
          <p data-testid="match-history-empty" className="py-3 text-body font-bold">{tx.historyEmpty}</p>
          <RoleArt role="elder" className="block w-40 mx-auto rounded-cut border-4 border-double border-ink [@media(max-height:500px)]:hidden" />
        </>
      )}
      <ul className="divide-y-2 divide-edge">
        {items.map(({ key, local: record, server }) => {
          // Only the server knows this one: it keeps the player's own side of the game, not the whole table.
          if (!record) {
            const s = server!;
            const role = ROLES[s.roleId as keyof typeof ROLES];
            return (
              <li key={key} data-testid="match-history-row" className="py-2">
                <div className="text-body font-bold">
                  {{ won: tx.youWon, draw: drawText, lost: tx.youLost }[sideResult(s)]}
                  {!s.unrated && elo(s.eloDelta)}
                </div>
                <div className="text-caption text-fg-muted">
                  {fmtDate(s.createdAt)} · {s.rounds} {isVi ? 'đêm' : s.rounds === 1 ? 'night' : 'nights'} · {s.playerCount} {isVi ? 'người' : 'players'} · {s.roomCode}
                </div>
                {role && <div className="text-caption text-accent">{role.name[lang] || role.name.vi}</div>}
              </li>
            );
          }
          const winnerText =
            record.winner === 'draw'
              ? drawText
              : record.winner === 'werewolves'
              ? isVi ? 'Phe Ma Sói thắng' : 'Werewolves win'
              : record.winner === 'tanner'
              ? isVi ? 'Kẻ Chán Đời thắng' : 'Tanner wins'
              : record.winner === 'lovers'
              ? isVi ? 'Phe Tình Nhân thắng' : 'Lovers win'
              : isVi ? 'Phe Dân Làng thắng' : 'Villagers win';
          return (
            <li key={key} data-testid="match-history-row" className="py-2">
              <div className="text-body font-bold">
                {winnerText}
                {server && !server.unrated && elo(server.eloDelta)}
              </div>
              {record.covered && <div className="text-caption text-fg-muted">{isVi ? 'Máy chơi hộ tới hết ván: không tính thắng' : 'A bot played to the end: not your win'}</div>}
              <div className="text-caption text-fg-muted">
                {/* A Solo table carries a made-up "ONL-…" code, so name the mode unless the game really was Online. */}
                {fmtDate(record.date)} · {record.rounds} {isVi ? 'đêm' : record.rounds === 1 ? 'night' : 'nights'} · {record.playersCount} {isVi ? 'người' : 'players'} ·{' '}
                {record.id.startsWith('match_onl_') ? record.roomId : record.roomId.startsWith('GM-') ? tx.gm : tx.playBots}
              </div>
              <details>
                <summary className="min-h-[44px] flex items-center gap-1 text-body font-bold cursor-pointer">
                  <ChevronRight className="w-5 h-5 [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
                  {isVi ? 'Vai cuối trận' : 'Final roles'}
                </summary>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {record.roster.map((player, idx) => {
                    const role = ROLES[player.roleId];
                    return (
                      <li key={idx} className={`min-w-0 text-caption break-words ${player.isAlive ? '' : 'text-fg-muted line-through'}`}>
                        {player.name}
                        <span className="block text-accent">{role.name[lang] || role.name.vi}</span>
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
