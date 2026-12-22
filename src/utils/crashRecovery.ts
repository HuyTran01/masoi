// Startup crash screen logic. Kept free of i18n/App imports: it must work when those are what failed.
const SESSION_KEYS = ['werewolf_active_match_v1', 'werewolf_active_online_room', 'werewolf_active_gm_host'];

export function isChunkLoadError(message: string): boolean {
  return /dynamically imported module|module script failed|ChunkLoadError/i.test(message);
}

/** Drops what could crash a resume. Login token, settings and match history stay. */
export function clearSessionData(local: Storage, session: Storage): void {
  local.removeItem('werewolf_user');
  for (const key of SESSION_KEYS) session.removeItem(key);
}

export function crashText(lang: string | null) {
  return lang === 'en'
    ? { title: 'Something went wrong', body: 'The game could not start. Press the button to reload.', button: 'Reload the village' }
    : { title: 'Game gặp sự cố', body: 'Không mở được game. Nhấn nút bên dưới để tải lại.', button: 'Tải lại làng' };
}
