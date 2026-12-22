import React from 'react';
import { LeaderboardUser, Language, RoleId } from '../types/game';
import { loadHistory, loadLeaderboard } from '../utils/storage';
import { ROLES } from '../game/roles';

interface LeaderboardViewProps {
  lang: Language;
  users?: LeaderboardUser[];
}

const DEMO_LEADERBOARD_IDS = new Set([
  'user_1',
  'user_2',
  'user_3',
  'user_4',
  'user_5',
  'user_6',
]);
const DEMO_HISTORY_IDS = new Set(['match_1092', 'match_1091']);

function buildLocalSessionUser(isVi: boolean): LeaderboardUser | null {
  try {
    const realHistory = loadHistory().filter((r) => !DEMO_HISTORY_IDS.has(r.id));
    const rawUser = localStorage.getItem('werewolf_user');
    const parsed = rawUser ? JSON.parse(rawUser) : null;
    const savedMatches = typeof parsed?.matchesPlayed === 'number' ? parsed.matchesPlayed : 0;
    const matchesPlayed = Math.max(savedMatches, realHistory.length);
    if (matchesPlayed <= 0) return null;

    const wins =
      typeof parsed?.wins === 'number' ? Math.min(matchesPlayed, Math.max(0, parsed.wins)) : 0;
    const winRate = Number(((wins / matchesPlayed) * 100).toFixed(1));
    const roleCounts = new Map<RoleId, number>();
    const playerName =
      typeof parsed?.name === 'string' && parsed.name.trim()
        ? parsed.name.trim()
        : isVi
        ? 'Bạn'
        : 'You';
    for (const rec of realHistory) {
      const entry = rec.roster.find((p) => p.name === playerName) || rec.roster[0];
      if (entry?.roleId && entry.roleId in ROLES) {
        roleCounts.set(entry.roleId, (roleCounts.get(entry.roleId) || 0) + 1);
      }
    }
    let favoriteRole: RoleId = 'villager';
    let topCount = 0;
    for (const [roleId, count] of roleCounts.entries()) {
      if (count > topCount) {
        topCount = count;
        favoriteRole = roleId;
      }
    }

    return {
      id: typeof parsed?.id === 'string' && parsed.id ? parsed.id : 'local_player',
      name: playerName,
      avatar: typeof parsed?.avatar === 'string' && parsed.avatar ? parsed.avatar : '🐺',
      elo: typeof parsed?.elo === 'number' && Number.isFinite(parsed.elo) ? parsed.elo : 1620,
      matchesPlayed,
      wins,
      winRate,
      favoriteRole,
      badges: [isVi ? 'Lịch sử thực tế' : 'Live Session'],
    };
  } catch {
    return null;
  }
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({ lang, users: usersProp }) => {
  const isVi = lang === 'vi';
  const storedUsers: LeaderboardUser[] = usersProp ?? loadLeaderboard();
  const realStoredUsers = storedUsers.filter((u) => !DEMO_LEADERBOARD_IDS.has(u.id));
  const localUser = usersProp ? null : buildLocalSessionUser(isVi);
  const realUsers = [...realStoredUsers];
  if (localUser && !realUsers.some((u) => u.id === localUser.id)) {
    realUsers.push(localUser);
  }
  realUsers.sort((a, b) => b.elo - a.elo);

  const showingDemoFallback = realUsers.length === 0;
  const visibleUsers = showingDemoFallback ? storedUsers : realUsers;

  return (
    <div className="space-y-2">
      {showingDemoFallback && (
        <p data-testid="leaderboard-demo-badge" className="border-2 border-accent rounded-cut px-3 py-2 text-caption font-bold">
          {isVi ? 'Dữ liệu mẫu. Thành tích của bạn hiện sau ván đầu tiên.' : 'Sample data. Your stats appear after your first match.'}
        </p>
      )}
      <ol className="divide-y-2 divide-edge">
        {visibleUsers.map((user, idx) => {
          const favRole = ROLES[user.favoriteRole] || ROLES.villager;
          return (
            <li key={user.id} className="flex items-center gap-3 min-h-[56px] py-1.5">
              <span className={`w-8 shrink-0 text-center font-title text-name ${idx < 3 ? 'text-accent' : 'text-fg-muted'}`}>{idx + 1}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-body font-bold break-words">
                  {user.name}
                  {DEMO_LEADERBOARD_IDS.has(user.id) && <span className="ml-2 text-caption font-normal text-fg-muted">{isVi ? 'mẫu' : 'sample'}</span>}
                </span>
                <span className="block text-caption text-fg-muted">
                  {isVi ? `Thắng ${user.wins}/${user.matchesPlayed} (${user.winRate}%)` : `Won ${user.wins}/${user.matchesPlayed} (${user.winRate}%)`} · {favRole.name[lang] || favRole.name.vi}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-title text-name leading-6">{user.elo}</span>
                <span className="block text-xs text-fg-muted">ELO</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
