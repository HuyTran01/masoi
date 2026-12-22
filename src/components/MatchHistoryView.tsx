import { RoleArt } from './art/RoleArt';
import React from 'react';
import { ChevronRight } from 'lucide-react';
import { GameHistoryRecord, Language } from '../types/game';
import { loadHistory } from '../utils/storage';
import { ROLES } from '../game/roles';
import { UI_TEXT } from '../utils/i18n';

interface MatchHistoryViewProps {
  lang: Language;
  history?: GameHistoryRecord[];
}

const DEMO_HISTORY_IDS = new Set(['match_1092', 'match_1091']);

export const MatchHistoryView: React.FC<MatchHistoryViewProps> = ({ lang, history: historyProp }) => {
  const isVi = lang === 'vi';
  // New records store ISO. Older ones hold a localized string: re-parsing a vi-VN one swaps day and month, so print it as is.
  const fmtDate = (raw: string) => {
    const d = new Date(/^\d{4}-/.test(raw) ? raw : NaN);
    return Number.isNaN(d.getTime()) ? raw : d.toLocaleString(isVi ? 'vi-VN' : 'en-US');
  };
  const allRecords: GameHistoryRecord[] = historyProp ?? loadHistory();
  const realRecords = allRecords.filter((r) => !DEMO_HISTORY_IDS.has(r.id));
  const showingDemoFallback = realRecords.length === 0;
  const visibleHistory = showingDemoFallback ? allRecords : realRecords;

  return (
    <div className="space-y-2">
      {showingDemoFallback && (
        <p data-testid="match-history-demo-badge" className="border-2 border-accent rounded-cut px-3 py-2 text-caption font-bold">
          {isVi ? 'Trận mẫu. Lịch sử của bạn hiện sau ván đầu tiên.' : 'Sample matches. Your history appears after your first match.'}
        </p>
      )}
      <ul className="divide-y-2 divide-edge">
        {visibleHistory.map((record) => {
          const winnerText =
            record.winner === 'draw'
              ? UI_TEXT[lang].winDraw
              : record.winner === 'werewolves'
              ? isVi ? 'Phe Ma Sói thắng' : 'Werewolves win'
              : record.winner === 'tanner'
              ? isVi ? 'Kẻ Chán Đời thắng' : 'Tanner wins'
              : record.winner === 'lovers'
              ? isVi ? 'Phe Tình Nhân thắng' : 'Lovers win'
              : isVi ? 'Phe Dân Làng thắng' : 'Villagers win';
          return (
            <li key={record.id} className="py-2">
              <div className="text-body font-bold">
                {winnerText}
                {DEMO_HISTORY_IDS.has(record.id) && <span className="ml-2 text-caption font-normal text-fg-muted">{isVi ? 'mẫu' : 'sample'}</span>}
              </div>
              <div className="text-caption text-fg-muted">
                {fmtDate(record.date)} · {record.rounds} {isVi ? 'đêm' : 'nights'} · {record.playersCount} {isVi ? 'người' : 'players'} · {record.roomId}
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
      {showingDemoFallback && <RoleArt role="elder" className="block w-40 mx-auto rounded-cut border-4 border-double border-ink [@media(max-height:500px)]:hidden" />}
    </div>
  );
};
