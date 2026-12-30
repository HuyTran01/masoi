import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, ChevronDown, DoorClosed, DoorOpen, Eye, EyeOff, KeyRound, Lock, LockOpen, LogIn, LogOut, Mail, Pencil, RefreshCw, Save, Search, Shield, Trash2, Users, Zap } from 'lucide-react';
import { GOOGLE_CLIENT_ID } from '../config/google';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { Button, IconButton } from './ui/Button';
import { AdminFeedbackTab, FEEDBACK_TAB, useNewFeedback } from './AdminFeedbackTab';

type AdminLang = 'vi' | 'en';

const LANG_KEY = 'werewolf_lang';
const TOKEN_KEY = 'masoi_admin_token';
const WORKERS_AI_DEFAULT_MODEL = '@cf/aisingapore/gemma-sea-lion-v4-27b-it'; // keep equal to DEFAULT_WORKERS_AI_MODEL (adminApi.test checks)

function readInitialAdminLang(): AdminLang {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

const ADMIN_TEXT = {
  vi: {
    hidePassword: 'Ẩn mật khẩu',
    showPassword: 'Hiện mật khẩu',
    lockedRetry: (mins: number) => `Bị khóa, thử lại sau ${mins} phút.`,
    errorGeneric: 'Lỗi.',
    usernameAria: 'Tên đăng nhập',
    passwordPlaceholder: 'Mật khẩu',
    loginBtn: 'Đăng nhập',
    typePassword: 'Nhập mật khẩu để vào',
    forgotPassword: 'Quên mật khẩu',
    setPassword: 'Đặt mật khẩu',
    newPasswordPlaceholder: 'Mật khẩu mới (≥ 10 ký tự)',
    newPasswordAria: 'Mật khẩu mới',
    saved: 'Đã lưu',
    saveErrorPrefix: 'Sai',
    errorShort: 'Lỗi',
    passwordChanged: 'Đã đổi mật khẩu',
    changePasswordAria: 'Đổi mật khẩu',
    logoutAria: 'Đăng xuất',
    oldPasswordPlaceholder: 'Mật khẩu cũ',
    oldPasswordAria: 'Mật khẩu cũ',
    savePasswordAria: 'Lưu mật khẩu',
    saveBtn: 'Lưu',
    adminNavAria: 'Quản trị',
    tabAi: 'Bot AI',
    tabAccounts: 'Tài khoản',
    toggleEnabled: 'Bật',
    toggleSolo: 'Solo',
    toggleOnline: 'Online',
    providerLabel: 'Nhà cung cấp',
    providerWorkersAi: 'Workers AI (free 10k/ngày)',
    providerOpenai: 'Endpoint chuẩn OpenAI',
    workersAiMissing: 'Chưa có binding AI ở server này.',
    modelLabel: 'Model',
    baseUrlLabel: 'Base URL',
    apiKeyLabel: 'API key',
    apiKeySavedPlaceholder: '•••• đã lưu',
    apiKeyEmptyPlaceholder: 'chưa có',
    clearKeyAria: 'Xóa key',
    timeoutLabel: 'Timeout (s)',
    dailyLimitLabel: 'Lượt/ngày',
    perMatchLimitLabel: 'Lượt/ván Online',
    soloIpLimitLabel: 'Solo/mạng/ngày',
    netLimitLabel: 'Online/mạng/ngày',
    chatLimitLabel: 'Đáp chat/vòng',
    limitHint: '0 là không giới hạn',
    capHit: {
      daily: 'Chạm trần Lượt/ngày',
      match: 'Chạm trần Lượt/ván Online',
      share: 'Chat hết phần của Lượt/ván Online',
      chat: 'Chạm trần Đáp chat/vòng',
      ip: 'Chạm trần Solo/mạng/ngày',
      net: 'Chạm trần Online/mạng/ngày',
    },
    testBtn: 'Thử',
    testAria: 'Thử kết nối',
    todayLabel: (day: string) => `Hôm nay (${day})`,
    callsSummary: (calls: number, ok: number, fail: number, tokIn: number, tokOut: number) =>
      `${calls} lượt gọi (${ok} OK · ${fail} lỗi) · ${tokIn}+${tokOut} token`,
    quotaNote: (count: number, dailyLimit: number) =>
      `Hạn mức ${count}${dailyLimit > 0 ? ` / ${dailyLimit}` : ''} đếm theo lô 5 lượt giữ chỗ nên thường cao hơn số lượt gọi thật.`,
    lastErrorLabel: 'Lỗi gần nhất',
    recentLogTitle: (n: number) => `Nhật ký ${n} dòng gần nhất`,
    refreshAria: 'Làm mới',
    fallbackAria: 'Rơi về logic cũ',
    kindLabel: { night: 'Đêm', vote: 'Vote', chat: 'Chat', think: 'Nghĩ' } as const,
    accountsSectionAria: 'Tài khoản',
    accountsSearchPlaceholder: 'Tìm tài khoản…',
    accountsSearchAria: 'Tìm tài khoản',
    accountsCount: (total: number) => `${total} tài khoản`,
    accountsLoading: 'Đang tải…',
    accountsEmpty: 'Không có tài khoản nào.',
    accountsLoadError: (status: number) => `Lỗi tải danh sách (${status}).`,
    deleteFailed: (status: number) => `Xóa thất bại (${status}).`,
    deletedNotice: (displayName: string, username: string) => `Đã xóa ${displayName} (@${username})`,
    winsOfMatches: (wins: number, matches: number) => `${wins}/${matches} thắng`,
    deleteAccountTitle: (name: string) => `Xóa ${name}`,
    deleteModalTitle: 'Xóa tài khoản?',
    deleteConfirmPrefix: 'Xóa vĩnh viễn',
    deleteCascadeNote: 'Bạn bè, lời mời và lịch sử đấu của tài khoản này cũng bị xóa.',
    cancelBtn: 'Hủy',
    deleteBtn: 'Xóa',
    resetAria: (name: string) => `Đặt lại mật khẩu ${name}`,
    signOutAria: (name: string) => `Đăng xuất ${name} khỏi mọi thiết bị`,
    signedOutNotice: (name: string) => `Đã đăng xuất ${name} khỏi mọi thiết bị.`,
    signOutFailed: (status: number) => `Đăng xuất thất bại (${status}).`,
    resetTitle: 'Đặt lại mật khẩu?',
    resetCodeTitle: 'Mã tạm',
    resetNote: 'Mật khẩu cũ mất hiệu lực, mọi máy bị đăng xuất.',
    resetBtn: 'Tạo mã',
    resetCodeNote: 'Chỉ hiện một lần. Hết hạn sau 24 giờ.',
    resetFailed: (status: number) => `Đặt lại thất bại (${status}).`,
    closeBtn: 'Đóng',
    lockedBadge: 'Đang khóa',
    lockAria: (name: string) => `Khóa ${name}`,
    unlockAria: (name: string) => `Mở khóa ${name}`,
    lockTitle: (name: string) => `Khóa ${name}?`,
    unlockTitle: (name: string) => `Mở khóa ${name}?`,
    lockNote: 'Người này bị đăng xuất và không đăng nhập được.',
    lockBtn: 'Khóa',
    unlockBtn: 'Mở khóa',
    lockedNotice: (name: string) => `Đã khóa ${name}.`,
    unlockedNotice: (name: string) => `Đã mở khóa ${name}.`,
    renameAria: (name: string) => `Đổi tên ${name}`,
    renameTitle: (name: string) => `Đổi tên ${name}?`,
    renameInput: 'Tên hiển thị mới',
    renameBtn: 'Đổi tên',
    renamedNotice: (name: string) => `Đã đổi tên thành ${name}.`,
    closeGameBtn: 'Tạm đóng game',
    openGameBtn: 'Game đang đóng · Mở lại',
    closeGameTitle: 'Tạm đóng game?',
    openGameTitle: 'Mở lại game?',
    closeGameNote: 'Không đăng ký, không tạo và không vào phòng. Phòng đang chơi và chơi với máy vẫn chạy.',
    closeGameConfirm: 'Đóng game',
    openGameConfirm: 'Mở lại',
    actionFailed: (status: number) => `Không làm được (${status}).`,
    switchLangAria: 'Switch to English',
  },
  en: {
    hidePassword: 'Hide password',
    showPassword: 'Show password',
    lockedRetry: (mins: number) => `Locked out, try again in ${mins} min.`,
    errorGeneric: 'Error.',
    usernameAria: 'Username',
    passwordPlaceholder: 'Password',
    loginBtn: 'Sign in',
    typePassword: 'Type the password to sign in',
    forgotPassword: 'Forgot password',
    setPassword: 'Set password',
    newPasswordPlaceholder: 'New password (≥ 10 chars)',
    newPasswordAria: 'New password',
    saved: 'Saved',
    saveErrorPrefix: 'Error',
    errorShort: 'Error',
    passwordChanged: 'Password updated',
    changePasswordAria: 'Change password',
    logoutAria: 'Sign out',
    oldPasswordPlaceholder: 'Current password',
    oldPasswordAria: 'Current password',
    savePasswordAria: 'Save password',
    saveBtn: 'Save',
    adminNavAria: 'Admin sections',
    tabAi: 'Bot AI',
    tabAccounts: 'Accounts',
    toggleEnabled: 'Enabled',
    toggleSolo: 'Solo',
    toggleOnline: 'Online',
    providerLabel: 'Provider',
    providerWorkersAi: 'Workers AI (free 10k/day)',
    providerOpenai: 'OpenAI-compatible endpoint',
    workersAiMissing: 'Workers AI binding is not configured on this server.',
    modelLabel: 'Model',
    baseUrlLabel: 'Base URL',
    apiKeyLabel: 'API key',
    apiKeySavedPlaceholder: '•••• saved',
    apiKeyEmptyPlaceholder: 'not set',
    clearKeyAria: 'Clear key',
    timeoutLabel: 'Timeout (s)',
    dailyLimitLabel: 'Calls/day',
    perMatchLimitLabel: 'Calls/Online game',
    soloIpLimitLabel: 'Solo/network/day',
    netLimitLabel: 'Online/network/day',
    chatLimitLabel: 'Chat replies/round',
    limitHint: '0 means no limit',
    capHit: {
      daily: 'Hit Calls/day',
      match: 'Hit Calls/Online game',
      share: 'Chat used its share of Calls/Online game',
      chat: 'Hit Chat replies/round',
      ip: 'Hit Solo/network/day',
      net: 'Hit Online/network/day',
    },
    testBtn: 'Test',
    testAria: 'Test connection',
    todayLabel: (day: string) => `Today (${day})`,
    callsSummary: (calls: number, ok: number, fail: number, tokIn: number, tokOut: number) =>
      `${calls} calls (${ok} OK · ${fail} failed) · ${tokIn}+${tokOut} tokens`,
    quotaNote: (count: number, dailyLimit: number) =>
      `Quota ${count}${dailyLimit > 0 ? ` / ${dailyLimit}` : ''} reserves calls in chunks of 5, so it reads higher than actual calls.`,
    lastErrorLabel: 'Last error',
    recentLogTitle: (n: number) => `Last ${n} entries`,
    refreshAria: 'Refresh',
    fallbackAria: 'Fell back to scripted logic',
    kindLabel: { night: 'Night', vote: 'Vote', chat: 'Chat', think: 'Think' } as const,
    accountsSectionAria: 'Accounts',
    accountsSearchPlaceholder: 'Search accounts…',
    accountsSearchAria: 'Search accounts',
    accountsCount: (total: number) => `${total} ${total === 1 ? 'account' : 'accounts'}`,
    accountsLoading: 'Loading…',
    accountsEmpty: 'No accounts found.',
    accountsLoadError: (status: number) => `Failed to load accounts (${status}).`,
    deleteFailed: (status: number) => `Delete failed (${status}).`,
    deletedNotice: (displayName: string, username: string) => `Deleted ${displayName} (@${username})`,
    winsOfMatches: (wins: number, matches: number) => `${wins}/${matches} wins`,
    deleteAccountTitle: (name: string) => `Delete ${name}`,
    deleteModalTitle: 'Delete account?',
    deleteConfirmPrefix: 'Permanently delete',
    deleteCascadeNote: 'Friends, requests, and match history for this account will also be removed.',
    cancelBtn: 'Cancel',
    deleteBtn: 'Delete',
    resetAria: (name: string) => `Reset password for ${name}`,
    signOutAria: (name: string) => `Sign ${name} out everywhere`,
    signedOutNotice: (name: string) => `${name} is signed out everywhere.`,
    signOutFailed: (status: number) => `Sign-out failed (${status}).`,
    resetTitle: 'Reset password?',
    resetCodeTitle: 'One-time code',
    resetNote: 'The old password stops working and every device is signed out.',
    resetBtn: 'Create code',
    resetCodeNote: 'Shown once. Expires in 24 hours.',
    resetFailed: (status: number) => `Reset failed (${status}).`,
    closeBtn: 'Close',
    lockedBadge: 'Locked',
    lockAria: (name: string) => `Lock ${name}`,
    unlockAria: (name: string) => `Unlock ${name}`,
    lockTitle: (name: string) => `Lock ${name}?`,
    unlockTitle: (name: string) => `Unlock ${name}?`,
    lockNote: 'They are signed out and cannot sign in.',
    lockBtn: 'Lock',
    unlockBtn: 'Unlock',
    lockedNotice: (name: string) => `${name} is locked.`,
    unlockedNotice: (name: string) => `${name} is unlocked.`,
    renameAria: (name: string) => `Rename ${name}`,
    renameTitle: (name: string) => `Rename ${name}?`,
    renameInput: 'New display name',
    renameBtn: 'Rename',
    renamedNotice: (name: string) => `Renamed to ${name}.`,
    closeGameBtn: 'Close the game',
    openGameBtn: 'Game is closed · Reopen',
    closeGameTitle: 'Close the game?',
    openGameTitle: 'Reopen the game?',
    closeGameNote: 'No sign-ups, no new rooms, no joining. Running rooms and playing against bots carry on.',
    closeGameConfirm: 'Close it',
    openGameConfirm: 'Reopen',
    actionFailed: (status: number) => `That did not work (${status}).`,
    switchLangAria: 'Chuyển sang Tiếng Việt',
  },
} as const;

interface PublicSettings {
  enabled: boolean;
  solo: boolean;
  online: boolean;
  provider: 'workers_ai' | 'openai';
  model: string;
  baseUrl: string;
  apiKeySet: boolean;
  timeoutMs: number;
  dailyLimit: number;
  perMatchLimit: number;
  chatReplyLimit: number;
  soloIpDailyLimit: number;
  netDailyLimit?: number;
}
interface CallLog {
  at: number;
  mode: 'solo' | 'online';
  kind?: 'night' | 'vote' | 'chat' | 'think';
  cap?: 'daily' | 'match' | 'share' | 'chat' | 'ip';
  n?: number;
  ok: boolean;
  ms: number;
  reason?: string;
}
interface Usage {
  day: string;
  count: number;
  tokIn: number;
  tokOut: number;
  calls?: number;
  ok?: number;
  fail?: number;
  log?: CallLog[];
  lastError?: { at: number; msg: string };
}
interface TestResult {
  ok: boolean;
  ms?: number;
  provider?: string;
  model?: string;
  sample?: string;
  tin?: number;
  tout?: number;
  error?: string;
  field?: string;
}
interface AdminAccount {
  id: string;
  username: string;
  displayName: string;
  avatar: string;
  region: string;
  elo: number;
  matchesPlayed: number;
  wins: number;
  createdAt: number;
  lastSeenAt: number;
  locked: boolean;
  hasGoogle: boolean;
}
const MODE_LABEL = { solo: 'Solo', online: 'Online' } as const;
const formatClock = (t: number, lang: AdminLang) =>
  new Date(t).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', { hour12: false });

/** The server writes its errors in Vietnamese; the English panel words them by code (or by the refused field). */
const ENGLISH_ERRORS: Record<string, string> = {
  BAD_CREDENTIALS: 'Wrong password.',
  UNAUTHORIZED: 'Please sign in again.',
  WEAK_PASSWORD: 'The password needs 10 to 128 characters.',
  NOT_OWNER: 'That Google account is not the recovery email.',
  INVALID_NAME: 'That name cannot be used (2 to 40 characters).',
  INVALID_ID: 'Invalid account id.',
  NOT_FOUND: 'That account does not exist.',
  NO_PASSWORD: 'This account signs in with Google.',
  baseUrl: 'Invalid URL (needs https://… or http://localhost).',
  model: 'The model name is missing.',
  provider: 'Invalid provider.',
  apiKeyRequired: 'Changing the Base URL needs the API key typed again (or clear the saved one).',
};
export function adminErrorText(data: { code?: string; field?: string; error?: string }, lang: AdminLang): string | undefined {
  return (lang === 'en' && data.error && ENGLISH_ERRORS[data.field ?? data.code ?? '']) || data.error;
}

async function api<T = any>(path: string, token: string | null, method = 'GET', body?: unknown): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // offline: callers treat it like any failed request, so their busy flags are cleared
    return { status: 0, data: {} as T };
  }
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    // non-JSON error page
  }
  if (data?.error) data.error = adminErrorText(data, readInitialAdminLang());
  return { status: res.status, data };
}

// Admin is a plain paper sheet: day tokens, body face for headings, no textures.
const input =
  'w-full min-h-12 rounded-cut bg-bg border-2 border-fg-muted px-3 text-base text-fg placeholder:text-fg-muted';
const card = 'ui-panel !bg-none p-4 space-y-3';
const heading = 'flex items-center gap-2 font-body font-bold';

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer min-h-12 min-w-touch">
      <input type="checkbox" role="switch" className="w-7 h-7 accent-[var(--accent)] cursor-pointer" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2 text-sm text-fg-muted">
      <span>{label}</span>
      {children}
    </label>
  );
}

function PasswordInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  hideLabel,
  showLabel,
  autoComplete,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  ariaLabel: string;
  hideLabel: string;
  showLabel: string;
  autoComplete?: string;
  testId?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        className={`${input} pr-12`}
        type={show ? 'text' : 'password'}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? hideLabel : showLabel}
        title={show ? hideLabel : showLabel}
        className="absolute right-0.5 top-1/2 -translate-y-1/2 grid place-items-center h-11 w-11 rounded-cut text-fg-muted hover:text-fg cursor-pointer"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** The model box when the provider changes: neither side can run the other's model id (Workers AI's start with @cf/). */
export function modelForProvider(next: 'openai' | 'workers_ai', model: string): string {
  const workers = model.startsWith('@cf/');
  return next === 'openai' ? (workers ? '' : model) : workers ? model : WORKERS_AI_DEFAULT_MODEL;
}

/** The per-network box: back at the default it showed while unset, it stays unset and keeps following the daily limit. */
export const netFieldValue = (n: number, atFocus: number | undefined, daily: number): number | undefined =>
  atFocus === undefined && n === Math.ceil(daily / 3) ? undefined : n;

/** A box left blank keeps what it held when entered: saved as 0 it would lift the limit. */
export function numberOnBlur(draft: string, before: number, min: number, max?: number): number {
  const n = draft === '' ? before : Number(draft);
  return Math.max(min, max !== undefined ? Math.min(max, n) : n);
}

function NumInput({
  value,
  min = 0,
  max,
  onChange,
  testId,
}: {
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
  testId?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const before = useRef(value);
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  return (
    <input
      className={input}
      type="text"
      inputMode="numeric"
      value={draft}
      onFocus={() => {
        before.current = value;
      }}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/\D+/g, '').replace(/^0+(?=\d)/, '');
        setDraft(cleaned);
        if (cleaned !== '') {
          let n = Number(cleaned);
          if (max !== undefined) n = Math.min(max, n);
          onChange(Math.max(min, n));
        }
      }}
      onBlur={() => {
        const n = numberOnBlur(draft, before.current, min, max);
        setDraft(String(n));
        onChange(n);
      }}
      data-testid={testId}
    />
  );
}

interface Ask {
  title: string;
  note?: string;
  /** Present: the dialog has a text box, starting with this. */
  value?: string;
  inputLabel?: string;
  confirm: string;
  danger?: boolean;
  /** An error line to show, or '' when done. */
  run: (value: string) => Promise<string>;
}

/** "Are you sure?", asked once. */
function AskDialog({ ask, cancel, onClose }: { ask: Ask; cancel: string; onClose: () => void }) {
  const ref = useRef<HTMLFormElement>(null);
  useFocusTrap(true, ref);
  const [value, setValue] = useState(ask.value ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (busy) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const failed = await ask.run(value);
    setBusy(false);
    if (failed) setError(failed);
    else onClose();
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-bg/[.78] p-4" role="dialog" aria-modal="true" aria-label={ask.title} data-testid="admin-ask-modal">
      <form ref={ref} onSubmit={go} className={`${card} w-full max-w-sm max-h-full overflow-y-auto`}>
        <h3 className={`${heading} text-base break-words`}>{ask.title}</h3>
        {ask.note && <p className={`text-sm ${ask.danger ? 'text-danger' : ''}`}>{ask.note}</p>}
        {ask.value !== undefined && (
          <input className={input} value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} aria-label={ask.inputLabel} data-testid="admin-ask-input" />
        )}
        {error && (
          <p role="alert" className="text-sm font-bold text-danger" data-testid="admin-ask-error">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          <Button disabled={busy} onClick={onClose} data-testid="admin-ask-cancel-btn">
            {cancel}
          </Button>
          <Button type="submit" variant={ask.danger ? 'danger' : undefined} busy={busy} data-testid="admin-ask-confirm-btn">
            {ask.confirm}
          </Button>
        </div>
      </form>
    </div>
  );
}

function LangToggleButton({ lang, onToggle }: { lang: AdminLang; onToggle: () => void }) {
  const t = ADMIN_TEXT[lang];
  return (
    <IconButton label={t.switchLangAria} onClick={onToggle} data-testid="admin-lang-toggle" className="!text-sm">
      {lang === 'vi' ? 'VI' : 'EN'}
    </IconButton>
  );
}

export default function AdminPage() {
  const [lang, setLang] = useState<AdminLang>(readInitialAdminLang);
  const [token, setToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [status, setStatus] = useState<{ configured: boolean; recoveryHint: string } | null>(null);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showRecover, setShowRecover] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const googleRef = useRef<HTMLDivElement>(null);

  const t = ADMIN_TEXT[lang];

  const toggleLang = useCallback(() => {
    setLang((prev) => {
      const next: AdminLang = prev === 'vi' ? 'en' : 'vi';
      try {
        localStorage.setItem(LANG_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    document.title = 'Admin';
    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    meta.content = 'noindex,nofollow';
    void api('/api/admin/status', null).then((r) => setStatus(r.data));
  }, []);

  const saveToken = useCallback((tok: string | null) => {
    setToken(tok);
    try {
      if (tok) sessionStorage.setItem(TOKEN_KEY, tok);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // storage blocked: the token only lives until reload
    }
  }, []);
  const logout = useCallback(() => saveToken(null), [saveToken]);

  const explain = (r: { status: number; data: any }) =>
    r.status === 429
      ? t.lockedRetry(Math.ceil((r.data.retryAfterSec ?? 60) / 60))
      : r.data?.error || t.errorGeneric;

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const r = await api('/api/admin/login', null, 'POST', { password });
    setBusy(false);
    setPassword('');
    if (r.data?.token) saveToken(r.data.token);
    else setMsg(explain(r));
  };

  const recoverWithGoogle = useCallback(
    async (idToken: string) => {
      setBusy(true);
      const r = await api('/api/admin/recover', null, 'POST', { idToken, newPassword });
      setBusy(false);
      if (r.data?.token) {
        setNewPassword('');
        saveToken(r.data.token);
      } else setMsg(explain(r));
    },
    [newPassword, lang]
  );
  const recoverRef = useRef(recoverWithGoogle);
  recoverRef.current = recoverWithGoogle;

  // Google button only exists while the recovery form is open and the new password is long enough.
  const canRecover = showRecover && newPassword.length >= 10;
  useEffect(() => {
    if (!canRecover) return;
    const render = () => {
      const gid = (window as any).google?.accounts?.id;
      if (!gid || !googleRef.current) return;
      gid.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r: { credential: string }) => void recoverRef.current(r.credential) });
      googleRef.current.innerHTML = '';
      gid.renderButton(googleRef.current, { theme: 'outline', size: 'large', text: 'signin_with' });
    };
    if ((window as any).google?.accounts?.id) return render();
    let script = document.querySelector<HTMLScriptElement>('script[data-gsi-client]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.dataset.gsiClient = '1';
      document.head.appendChild(script);
    }
    script.addEventListener('load', render);
    return () => script?.removeEventListener('load', render);
  }, [canRecover]);

  if (token) {
    return (
      <Panel
        lang={lang}
        onToggleLang={toggleLang}
        token={token}
        onLogout={logout}
        onNewToken={saveToken}
      />
    );
  }

  return (
    <main data-phase="day" className="min-h-dvh grid place-items-center bg-bg p-4 text-fg">
      <div className={`${card} w-full max-w-sm`}>
        <div className="flex items-center justify-between gap-2">
          <h1 className={`${heading} text-lg`}>
            <Shield className="h-5 w-5 text-accent" aria-hidden /> Admin
          </h1>
          <LangToggleButton lang={lang} onToggle={toggleLang} />
        </div>
        <form onSubmit={login} className="space-y-3">
          <input className={input} value="admin" readOnly aria-label={t.usernameAria} autoComplete="username" />
          <PasswordInput
            placeholder={t.passwordPlaceholder}
            ariaLabel={t.passwordPlaceholder}
            hideLabel={t.hidePassword}
            showLabel={t.showPassword}
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            testId="admin-password"
          />
          <Button type="submit" variant="primary" busy={busy} disabled={!password} lockedLabel={t.typePassword} className="w-full !font-body" data-testid="admin-login-btn">
            <LogIn className="h-5 w-5" aria-hidden /> {t.loginBtn}
          </Button>
        </form>
        {msg && (
          <p role="alert" className="text-sm font-bold text-danger" data-testid="admin-msg">
            {msg}
          </p>
        )}
        <Button variant="ghost" onClick={() => setShowRecover((v) => !v)} aria-expanded={showRecover} data-testid="admin-recover-toggle" className="!px-0 !text-sm">
          <KeyRound className="h-4 w-4" aria-hidden /> {status?.configured === false ? t.setPassword : t.forgotPassword}
        </Button>
        {showRecover && (
          <div className="space-y-3 border-t-2 border-edge pt-3">
            <PasswordInput
              placeholder={t.newPasswordPlaceholder}
              ariaLabel={t.newPasswordAria}
              hideLabel={t.hidePassword}
              showLabel={t.showPassword}
              autoComplete="new-password"
              value={newPassword}
              onChange={setNewPassword}
              testId="admin-new-password"
            />
            <p className="text-sm text-fg-muted break-words">Google: {status?.recoveryHint ?? '…'}</p>
            <div ref={googleRef} className="min-h-10" data-testid="admin-google-btn" />
          </div>
        )}
      </div>
    </main>
  );
}

function Panel({
  lang,
  onToggleLang,
  token,
  onLogout,
  onNewToken,
}: {
  lang: AdminLang;
  onToggleLang: () => void;
  token: string;
  onLogout: () => void;
  onNewToken: (t: string) => void;
}) {
  const t = ADMIN_TEXT[lang];
  const [tab, setTab] = useState<'ai' | 'accounts' | 'feedback'>('ai');
  const [newFeedback, setNewFeedback] = useNewFeedback(api, token);
  const [s, setS] = useState<PublicSettings | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [workersAi, setWorkersAi] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string; field?: string } | null>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState('');
  const [pw, setPw] = useState({ open: false, old: '', next: '' });
  const [loadFailed, setLoadFailed] = useState(false);
  const [closed, setClosed] = useState<boolean | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const closeAsk = useCallback(() => setAsk(null), []);
  useEffect(() => {
    void api('/api/admin/game', token).then((r) => typeof r.data?.closed === 'boolean' && setClosed(r.data.closed));
  }, [token]);
  const askGame = () =>
    setAsk({
      title: closed ? t.openGameTitle : t.closeGameTitle,
      note: closed ? undefined : t.closeGameNote,
      confirm: closed ? t.openGameConfirm : t.closeGameConfirm,
      danger: !closed,
      run: async () => {
        const r = await api('/api/admin/game', token, 'POST', { closed: !closed });
        if (r.status === 401) onLogout();
        else if (!r.data?.ok) return r.data?.error || t.actionFailed(r.status);
        else setClosed(r.data.closed);
        return '';
      },
    });

  const load = useCallback(async () => {
    setLoadFailed(false);
    const r = await api('/api/admin/ai', token);
    if (r.status === 401) return onLogout();
    if (r.data?.settings) {
      setS(r.data.settings);
      setUsage(r.data.usage);
      setWorkersAi(Boolean(r.data.workersAiAvailable));
    } else setLoadFailed(true);
  }, [token, onLogout]);
  // Once per mount: a new token (password change) must not reload over unsaved form edits.
  const netAtFocus = useRef<number | undefined>(undefined);
  useEffect(() => void load(), []);
  // Live view of the call log: refresh only the usage block so unsaved form edits are never overwritten.
  const loadUsage = useCallback(async () => {
    const r = await api('/api/admin/ai', token);
    if (r.status === 401) return onLogout();
    if (r.data?.usage) setUsage(r.data.usage);
  }, [token, onLogout]);
  useEffect(() => {
    if (tab !== 'ai') return;
    const id = window.setInterval(() => void loadUsage(), 8000);
    return () => window.clearInterval(id);
  }, [loadUsage, tab]);

  if (!s)
    return (
      <main data-phase="day" className="min-h-dvh grid place-content-center justify-items-center gap-3 bg-bg text-fg">
        {loadFailed ? (
          <>
            <p role="alert">{t.errorGeneric}</p>
            <div className="flex gap-2">
              <IconButton label={t.refreshAria} onClick={() => void load()} data-testid="admin-retry-btn">
                <RefreshCw className="h-5 w-5" aria-hidden />
              </IconButton>
              <IconButton label={t.logoutAria} onClick={onLogout}>
                <LogOut className="h-5 w-5" aria-hidden />
              </IconButton>
            </div>
          </>
        ) : (
          '…'
        )}
      </main>
    );
  // The key error belongs beside the key field, not under the buttons.
  const keyError = note?.field === 'apiKeyRequired' ? note.text : test?.field === 'apiKeyRequired' ? test.error : '';
  const set = <K extends keyof PublicSettings>(k: K, v: PublicSettings[K]) => setS({ ...s, [k]: v });

  // Exactly what Save sends; Test sends the same, so it always tests what is on screen.
  const formPayload = () => {
    const { apiKeySet: _k, ...rest } = s;
    // A newly typed key wins over "clear the old one".
    return { ...rest, ...(apiKey ? { apiKey } : clearKey ? { apiKey: '' } : {}) };
  };

  const save = async () => {
    setBusy('save');
    setNote(null);
    const r = await api('/api/admin/ai', token, 'PUT', formPayload());
    setBusy('');
    if (r.status === 401) return onLogout();
    if (r.data?.ok) {
      setS(r.data.settings);
      setApiKey('');
      setClearKey(false);
      setNote({ kind: 'ok', text: t.saved });
      void load();
    } else {
      setNote({ kind: 'err', text: r.data?.error ? `${t.saveErrorPrefix}: ${r.data.error}` : t.errorShort, field: r.data?.field });
      if (r.data?.field === 'apiKeyRequired') keyRef.current?.focus();
    }
  };

  const runTest = async () => {
    setBusy('test');
    setTest(null);
    const r = await api('/api/admin/ai/test', token, 'POST', formPayload());
    setBusy('');
    if (r.status === 401) return onLogout();
    setTest(r.data);
    if (r.data?.field === 'apiKeyRequired') keyRef.current?.focus();
    void loadUsage(); // usage only: reloading the settings would wipe the unsaved form that was just tested
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return; // a second submit would use the token the first one revokes
    setBusy('pw');
    const r = await api('/api/admin/password', token, 'POST', { oldPassword: pw.old, newPassword: pw.next });
    setBusy('');
    if (r.status === 401 && r.data?.code === 'UNAUTHORIZED') return onLogout();
    setTab('ai'); // the result note lives on that tab
    if (r.data?.token) {
      onNewToken(r.data.token);
      setPw({ open: false, old: '', next: '' });
      setNote({ kind: 'ok', text: t.passwordChanged });
    } else if (r.status === 429) setNote({ kind: 'err', text: t.lockedRetry(Math.ceil((r.data?.retryAfterSec ?? 60) / 60)) });
    else setNote({ kind: 'err', text: r.data?.error || t.errorShort });
  };

  return (
    <main data-phase="day" className="min-h-dvh bg-bg p-3 sm:p-4 text-fg">
      <div className="mx-auto w-full max-w-xl space-y-3">
        <header className="flex items-center gap-2">
          <h1 className={`${heading} flex-1 text-lg`}>
            <Shield className="h-5 w-5 text-accent" aria-hidden /> Admin
          </h1>
          <LangToggleButton lang={lang} onToggle={onToggleLang} />
          <IconButton label={t.changePasswordAria} onClick={() => setPw((p) => ({ ...p, open: !p.open }))} aria-expanded={pw.open} data-testid="admin-pw-toggle">
            <KeyRound className="h-5 w-5" aria-hidden />
          </IconButton>
          <IconButton label={t.logoutAria} onClick={onLogout} data-testid="admin-logout-btn">
            <LogOut className="h-5 w-5" aria-hidden />
          </IconButton>
        </header>

        {pw.open && (
          <form onSubmit={changePassword} className={card}>
            <PasswordInput
              placeholder={t.oldPasswordPlaceholder}
              ariaLabel={t.oldPasswordAria}
              hideLabel={t.hidePassword}
              showLabel={t.showPassword}
              autoComplete="current-password"
              value={pw.old}
              onChange={(v) => setPw({ ...pw, old: v })}
            />
            <PasswordInput
              placeholder={t.newPasswordPlaceholder}
              ariaLabel={t.newPasswordAria}
              hideLabel={t.hidePassword}
              showLabel={t.showPassword}
              autoComplete="new-password"
              value={pw.next}
              onChange={(v) => setPw({ ...pw, next: v })}
            />
            <Button type="submit" aria-label={t.savePasswordAria} disabled={pw.next.length < 10 || !pw.old || busy !== ''}>
              <Save className="h-4 w-4" aria-hidden /> {t.saveBtn}
            </Button>
          </form>
        )}

        {closed !== null && (
          <Button variant={closed ? 'danger' : undefined} onClick={askGame} className="w-full" data-testid="admin-game-btn">
            {closed ? <DoorClosed className="h-5 w-5" aria-hidden /> : <DoorOpen className="h-5 w-5" aria-hidden />}
            {closed ? t.openGameBtn : t.closeGameBtn}
          </Button>
        )}
        {ask && <AskDialog ask={ask} cancel={t.cancelBtn} onClose={closeAsk} />}

        <nav className="grid grid-cols-3 border-b-2 border-edge" role="tablist" aria-label={t.adminNavAria}>
          {(
            [
              ['ai', Bot, t.tabAi],
              ['accounts', Users, t.tabAccounts],
              ['feedback', Mail, newFeedback > 0 ? `${FEEDBACK_TAB[lang]} (${newFeedback})` : FEEDBACK_TAB[lang]],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              data-testid={`admin-tab-${id}`}
              className={`inline-flex items-center justify-center gap-2 px-3 min-h-12 text-sm cursor-pointer border-b-4 ${
                tab === id ? 'bg-surface-2 border-accent font-bold' : 'border-transparent text-fg-muted font-semibold'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden /> {label}
            </button>
          ))}
        </nav>

        {tab === 'feedback' ? (
          <AdminFeedbackTab lang={lang} token={token} api={api} onLogout={onLogout} onNewCount={setNewFeedback} />
        ) : tab === 'accounts' ? (
          <AccountsTab lang={lang} token={token} onLogout={onLogout} />
        ) : (
        <section className={card} aria-label="AI">
          <h2 className={`${heading} text-base`}>{t.tabAi}</h2>
          <div className="flex flex-wrap gap-x-6">
            <Toggle checked={s.enabled} onChange={(v) => set('enabled', v)} label={t.toggleEnabled} />
            <Toggle checked={s.solo} onChange={(v) => set('solo', v)} label={t.toggleSolo} />
            <Toggle checked={s.online} onChange={(v) => set('online', v)} label={t.toggleOnline} />
          </div>

          <Field label={t.providerLabel}>
            <div className="relative">
              <select
                className={`${input} appearance-none pr-9 truncate cursor-pointer`}
                value={s.provider}
                onChange={(e) => {
                  const next = e.target.value as PublicSettings['provider'];
                  setS({ ...s, provider: next, model: modelForProvider(next, s.model) });
                }}
                data-testid="admin-provider"
              >
                <option value="workers_ai">{t.providerWorkersAi}</option>
                <option value="openai">{t.providerOpenai}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-muted" aria-hidden />
            </div>
          </Field>
          {s.provider === 'workers_ai' && !workersAi && <p className="text-sm font-bold text-danger">{t.workersAiMissing}</p>}
          <Field label={t.modelLabel}>
            <input
              className={input}
              value={s.model}
              placeholder={s.provider === 'openai' ? 'gpt-4o-mini' : WORKERS_AI_DEFAULT_MODEL}
              onChange={(e) => set('model', e.target.value)}
              data-testid="admin-model"
            />
          </Field>
          {s.provider === 'openai' && (
            <>
              <Field label={t.baseUrlLabel}>
                <input className={input} value={s.baseUrl} placeholder="https://…/v1" onChange={(e) => set('baseUrl', e.target.value)} data-testid="admin-baseurl" />
              </Field>
              <Field label={t.apiKeyLabel}>
                <div className="flex gap-2">
                  <input
                    ref={keyRef}
                    className={`${input} ${keyError ? '!border-danger' : ''}`}
                    aria-invalid={Boolean(keyError)}
                    aria-describedby={keyError ? 'admin-key-error' : undefined}
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    placeholder={s.apiKeySet && !clearKey ? t.apiKeySavedPlaceholder : t.apiKeyEmptyPlaceholder}
                    onChange={(e) => setApiKey(e.target.value)}
                    data-testid="admin-apikey"
                  />
                  {s.apiKeySet && (
                    <IconButton variant="danger" label={t.clearKeyAria} onClick={() => setClearKey((v) => !v)} aria-pressed={clearKey} className={`!min-h-12 ${clearKey ? 'bg-danger/20' : ''}`}>
                      <Trash2 className="h-5 w-5" aria-hidden />
                    </IconButton>
                  )}
                </div>
              </Field>
              {keyError && (
                <p id="admin-key-error" role="alert" className="text-sm font-bold text-danger" data-testid="admin-key-error">
                  {keyError}
                </p>
              )}
            </>
          )}
          <Field label={t.timeoutLabel}>
            <NumInput value={Math.round(s.timeoutMs / 1000)} min={1} max={15} onChange={(n) => set('timeoutMs', n * 1000)} testId="admin-timeout" />
          </Field>
          <div>
            {/* items-end: a label that wraps does not push its box out of line with the others */}
            <div className="grid grid-cols-2 sm:grid-cols-3 items-end gap-2">
              <Field label={t.dailyLimitLabel}>
                <NumInput value={s.dailyLimit} min={0} max={100000} onChange={(n) => set('dailyLimit', n)} testId="admin-daily" />
              </Field>
              <Field label={t.perMatchLimitLabel}>
                <NumInput value={s.perMatchLimit} min={0} max={10000} onChange={(n) => set('perMatchLimit', n)} testId="admin-permatch" />
              </Field>
              <Field label={t.soloIpLimitLabel}>
                <NumInput value={s.soloIpDailyLimit} min={0} max={100000} onChange={(n) => set('soloIpDailyLimit', n)} testId="admin-soloip" />
              </Field>
              <Field label={t.netLimitLabel}>
                {/* Unset shows what applies: a third of the daily limit. Saved only once it is edited. */}
                <div onFocus={() => (netAtFocus.current = s.netDailyLimit)}>
                  <NumInput value={s.netDailyLimit ?? Math.ceil(s.dailyLimit / 3)} min={0} max={100000} onChange={(n) => set('netDailyLimit', netFieldValue(n, netAtFocus.current, s.dailyLimit))} testId="admin-netlimit" />
                </div>
              </Field>
              <Field label={t.chatLimitLabel}>
                <NumInput value={s.chatReplyLimit} min={0} max={10000} onChange={(n) => set('chatReplyLimit', n)} testId="admin-chatlimit" />
              </Field>
            </div>
            <p className="mt-1 text-sm text-fg-muted">{t.limitHint}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={save} busy={busy === 'save'} disabled={busy !== ''} data-testid="admin-save-btn" className="!font-body">
              <Save className="h-5 w-5" aria-hidden /> {t.saveBtn}
            </Button>
            <Button onClick={runTest} busy={busy === 'test'} disabled={busy !== ''} aria-label={t.testAria} data-testid="admin-test-btn">
              <Zap className="h-4 w-4" aria-hidden /> {t.testBtn}
            </Button>
            {((note && note.field !== 'apiKeyRequired') || (test && test.field !== 'apiKeyRequired')) && (
              <div className="flex flex-wrap items-center gap-2">
                {note && note.field !== 'apiKeyRequired' && (
                  <span role="status" className={`text-sm font-bold break-words ${note.kind === 'err' ? 'text-danger' : 'text-calm'}`} data-testid="admin-note">
                    {note.text}
                  </span>
                )}
                {test && test.field !== 'apiKeyRequired' && (
                  <div
                    className={`min-w-0 max-w-full rounded-cut border-2 px-3 py-1.5 text-sm ${test.ok ? 'border-calm text-calm' : 'border-danger text-danger'}`}
                    role="status"
                    data-testid="admin-test-result"
                  >
                    <div className="font-bold break-words">
                      {test.ok
                        ? `OK · ${test.provider === 'openai' ? 'OpenAI' : 'Workers AI'} · ${test.model} · ${((test.ms ?? 0) / 1000).toFixed(1)}s · ${test.tin ?? 0}/${test.tout ?? 0} token`
                        : `${t.errorShort} · ${test.model ?? ''} · ${((test.ms ?? 0) / 1000).toFixed(1)}s`}
                    </div>
                    <div className="mt-0.5 break-words text-fg">{test.ok ? `“${test.sample}”` : test.error}</div>
                  </div>
                )}
              </div>
            )}
          </div>

          {usage && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t-2 border-edge pt-3 text-sm text-fg-muted" data-testid="admin-usage">
              <dt className="whitespace-nowrap">{t.todayLabel(usage.day)}</dt>
              <dd className="text-fg break-words min-w-0">
                {t.callsSummary(usage.calls ?? 0, usage.ok ?? 0, usage.fail ?? 0, usage.tokIn, usage.tokOut)}
                <div className="text-fg-muted" data-testid="admin-quota-note">
                  {t.quotaNote(usage.count, s.dailyLimit)}
                </div>
              </dd>
              <dt className="whitespace-nowrap">{t.lastErrorLabel}</dt>
              <dd
                className={`min-w-0 break-words ${usage.lastError ? 'text-danger' : ''}`}
                data-testid="admin-last-error"
              >
                {usage.lastError ? `${formatClock(usage.lastError.at, lang)} · ${usage.lastError.msg}` : '—'}
              </dd>
            </dl>
          )}

          {usage && (
            <div className="border-t-2 border-edge pt-3 text-sm text-fg-muted" data-testid="admin-call-log">
              <div className="mb-1.5 flex items-center justify-between">
                <span>{t.recentLogTitle(Math.min(20, usage.log?.length ?? 0))}</span>
                <IconButton label={t.refreshAria} onClick={() => void loadUsage()} data-testid="admin-log-refresh">
                  <RefreshCw className="h-5 w-5" aria-hidden />
                </IconButton>
              </div>
              {usage.log?.length ? (
                <ul className="space-y-1">
                  {[...usage.log].reverse().map((e, i) => (
                    <li key={`${e.at}-${i}`} className="flex flex-wrap items-start gap-x-2" data-testid="admin-log-row" data-ok={e.ok ? '1' : '0'}>
                      {e.ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-calm" aria-label="OK" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-label={t.fallbackAria} />
                      )}
                      <span className="tabular-nums">{formatClock(e.at, lang)}</span>
                      <span className="text-fg">
                        {MODE_LABEL[e.mode]}
                        {e.kind && !e.cap && ` · ${t.kindLabel[e.kind]}`}
                      </span>
                      {!e.cap && <span className="tabular-nums">{e.ms}ms</span>}
                      {!e.ok && (
                        <span className="min-w-0 break-words text-danger">
                          {e.cap ? `${t.capHit[e.cap]}${(e.n ?? 1) > 1 ? ` ×${e.n}` : ''}` : e.reason}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>—</p>
              )}
            </div>
          )}
        </section>
        )}
      </div>
    </main>
  );
}

function AccountsTab({ lang, token, onLogout }: { lang: AdminLang; token: string; onLogout: () => void }) {
  const t = ADMIN_TEXT[lang];
  const [query, setQuery] = useState('');
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAll, setTotalAll] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<AdminAccount | null>(null);
  const deleteModalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(Boolean(confirmTarget), deleteModalRef);
  const [deleting, setDeleting] = useState(false);
  // The one-time code lives only here, until the dialog closes.
  const [reset, setReset] = useState<{ target: AdminAccount; code: string } | null>(null);
  const [resetting, setResetting] = useState(false);
  const resetModalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(Boolean(reset), resetModalRef);

  const [ask, setAsk] = useState<Ask | null>(null);
  const closeAsk = useCallback(() => setAsk(null), []);
  /** POSTs one change to an account and puts the answered row in place. */
  const change = async (target: AdminAccount, what: 'lock' | 'rename', body: object, done: (a: AdminAccount) => string) => {
    setError('');
    setNotice('');
    const r = await api(`/api/admin/accounts/${encodeURIComponent(target.id)}/${what}`, token, 'POST', body);
    if (r.status === 401) onLogout();
    else if (!r.data?.ok) return r.data?.error || t.actionFailed(r.status);
    else {
      setAccounts((prev) => prev.map((a) => (a.id === target.id ? r.data.account : a)));
      setNotice(done(r.data.account));
    }
    return '';
  };
  const askLock = (a: AdminAccount) =>
    setAsk({
      title: a.locked ? t.unlockTitle(a.displayName) : t.lockTitle(a.displayName),
      note: a.locked ? undefined : t.lockNote,
      confirm: a.locked ? t.unlockBtn : t.lockBtn,
      danger: !a.locked,
      run: () => change(a, 'lock', { locked: !a.locked }, (next) => (next.locked ? t.lockedNotice : t.unlockedNotice)(next.displayName)),
    });
  const askRename = (a: AdminAccount) =>
    setAsk({
      title: t.renameTitle(a.displayName),
      value: a.displayName,
      inputLabel: t.renameInput,
      confirm: t.renameBtn,
      run: (displayName) => change(a, 'rename', { displayName }, (next) => t.renamedNotice(next.displayName)),
    });

  const fetchSeqRef = useRef(0);
  const fetchAccounts = useCallback(
    async (q: string) => {
      const seq = ++fetchSeqRef.current;
      setLoading(true);
      setError('');
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const r = await api(`/api/admin/accounts${qs}`, token);
      if (seq !== fetchSeqRef.current) return; // an older search answered late
      setLoading(false);
      if (r.status === 401) return onLogout();
      if (!r.data?.ok || !Array.isArray(r.data.accounts)) {
        setError(r.data?.error || t.accountsLoadError(r.status));
        return;
      }
      setAccounts(r.data.accounts);
      setTotal(Number(r.data.total ?? r.data.accounts.length));
      setTotalAll(Number(r.data.totalAll ?? r.data.total ?? r.data.accounts.length));
    },
    [token, onLogout, t]
  );

  useEffect(() => {
    const id = window.setTimeout(() => void fetchAccounts(query), query ? 200 : 0);
    return () => window.clearTimeout(id);
  }, [query, fetchAccounts]);

  useEffect(() => {
    if (!confirmTarget || deleting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmTarget, deleting]);

  useEffect(() => {
    if (!reset || resetting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReset(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reset, resetting]);

  const confirmReset = async () => {
    if (!reset || resetting) return;
    setResetting(true);
    setError('');
    setNotice('');
    const { target } = reset;
    const r = await api(`/api/admin/accounts/${encodeURIComponent(target.id)}/reset-password`, token, 'POST');
    setResetting(false);
    if (r.status === 401) return onLogout();
    if (!r.data?.ok || !r.data.code) {
      setReset(null);
      setError(r.data?.error || t.resetFailed(r.status));
      return;
    }
    setReset({ target, code: String(r.data.code) });
  };

  const signOutAccount = async (target: { id: string; displayName: string }) => {
    setError('');
    setNotice('');
    const r = await api(`/api/admin/accounts/${encodeURIComponent(target.id)}/sign-out`, token, 'POST');
    if (r.status === 401) return onLogout();
    if (!r.data?.ok) return setError(r.data?.error || t.signOutFailed(r.status));
    setNotice(t.signedOutNotice(target.displayName));
  };

  const confirmDelete = async () => {
    if (!confirmTarget || deleting) return;
    setDeleting(true);
    setError('');
    setNotice('');
    const target = confirmTarget;
    const r = await api(`/api/admin/accounts/${encodeURIComponent(target.id)}`, token, 'DELETE');
    setDeleting(false);
    if (r.status === 401) return onLogout();
    if (!r.data?.ok) {
      setConfirmTarget(null);
      setError(r.data?.error || t.deleteFailed(r.status));
      return;
    }
    setConfirmTarget(null);
    setAccounts((prev) => prev.filter((a) => a.id !== target.id));
    setTotal((prev) => Math.max(0, prev - 1));
    setTotalAll((prev) => Math.max(0, prev - 1));
    setNotice(t.deletedNotice(target.displayName, target.username));
  };

  return (
    <section className={card} aria-label={t.accountsSectionAria}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-muted" aria-hidden />
          <input
            type="search"
            className={`${input} pl-9`}
            placeholder={t.accountsSearchPlaceholder}
            aria-label={t.accountsSearchAria}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="admin-accounts-search"
          />
        </div>
        <span className="text-sm font-semibold text-fg-muted tabular-nums whitespace-nowrap" data-testid="admin-accounts-count">
          {query.trim() ? `${total} / ${totalAll}` : t.accountsCount(total)}
        </span>
        <IconButton label={t.refreshAria} onClick={() => void fetchAccounts(query)} disabled={loading} data-testid="admin-accounts-refresh">
          <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} aria-hidden />
        </IconButton>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-cut border-2 border-danger px-3 py-2 text-sm text-danger"
          data-testid="admin-accounts-error"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-cut border-2 border-calm px-3 py-2 text-sm text-calm"
          data-testid="admin-accounts-notice"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      )}

      {loading && accounts.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">{t.accountsLoading}</p>
      ) : accounts.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted" data-testid="admin-accounts-empty">
          {t.accountsEmpty}
        </p>
      ) : (
        <ul className="divide-y-2 divide-edge border-y-2 border-edge" data-testid="admin-accounts-list">
          {accounts.map((acc) => (
            <li
              key={acc.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
              data-testid="admin-account-row"
              data-account-id={acc.id}
            >
              <div className="min-w-0 flex-1 max-sm:basis-full space-y-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="truncate text-base font-bold">{acc.displayName}</span>
                  {acc.locked && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-cut border-2 border-danger px-1.5 text-xs font-semibold text-danger">
                      <Lock className="h-3 w-3" aria-hidden /> {t.lockedBadge}
                    </span>
                  )}
                  {acc.hasGoogle && (
                    <span className="shrink-0 rounded-cut border-2 border-edge px-1.5 text-xs font-semibold text-fg-muted">
                      Google
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-fg-muted">
                  @{acc.username} · {acc.id}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-fg-muted tabular-nums">
                  <span>ELO {acc.elo}</span>
                  <span>{t.winsOfMatches(acc.wins, acc.matchesPlayed)}</span>
                  <span>{new Date(acc.createdAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN')}</span>
                </div>
              </div>
              {/* On a phone the buttons get a row of their own */}
              <div className="flex items-center gap-1 max-sm:ml-auto">
              <IconButton label={t.renameAria(acc.displayName)} onClick={() => askRename(acc)} data-testid={`admin-rename-btn-${acc.id}`}>
                <Pencil className="h-5 w-5" aria-hidden />
              </IconButton>
              <IconButton label={(acc.locked ? t.unlockAria : t.lockAria)(acc.displayName)} onClick={() => askLock(acc)} data-testid={`admin-lock-btn-${acc.id}`}>
                {acc.locked ? <LockOpen className="h-5 w-5" aria-hidden /> : <Lock className="h-5 w-5" aria-hidden />}
              </IconButton>
              {!acc.hasGoogle && (
                <IconButton label={t.resetAria(acc.displayName)} onClick={() => setReset({ target: acc, code: '' })} data-testid={`admin-reset-btn-${acc.id}`}>
                  <KeyRound className="h-5 w-5" aria-hidden />
                </IconButton>
              )}
              <IconButton label={t.signOutAria(acc.displayName)} onClick={() => void signOutAccount(acc)} data-testid={`admin-signout-btn-${acc.id}`}>
                <LogOut className="h-5 w-5" aria-hidden />
              </IconButton>
              <IconButton variant="danger" label={t.deleteAccountTitle(acc.displayName)} onClick={() => setConfirmTarget(acc)} data-testid={`admin-delete-btn-${acc.id}`}>
                <Trash2 className="h-5 w-5" aria-hidden />
              </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}

      {ask && <AskDialog ask={ask} cancel={t.cancelBtn} onClose={closeAsk} />}

      {reset && (
        <div
          ref={resetModalRef}
          className="fixed inset-0 z-50 grid place-items-center bg-bg/[.78] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-reset-title"
          data-testid="admin-reset-modal"
        >
          <div className={`${card} w-full max-w-sm max-h-full overflow-y-auto`}>
            <h3 id="admin-reset-title" className={`${heading} text-base`}>
              <KeyRound className="h-5 w-5 shrink-0" aria-hidden /> {reset.code ? t.resetCodeTitle : t.resetTitle}
            </h3>
            <div className="space-y-1.5 text-sm">
              <p className="break-words">
                <strong>{reset.target.displayName}</strong> <span className="text-fg-muted">(@{reset.target.username})</span>
              </p>
              {reset.code ? (
                <>
                  <p className="select-all text-center font-mono text-2xl tracking-wider py-2 border-2 border-accent rounded-cut" data-testid="admin-reset-code">
                    {reset.code}
                  </p>
                  <p className="text-fg-muted">{t.resetCodeNote}</p>
                </>
              ) : (
                <p className="text-danger">{t.resetNote}</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button disabled={resetting} onClick={() => setReset(null)} data-testid="admin-reset-close-btn">
                {reset.code ? t.closeBtn : t.cancelBtn}
              </Button>
              {!reset.code && (
                <Button variant="danger" busy={resetting} onClick={() => void confirmReset()} data-testid="admin-reset-confirm-btn">
                  {t.resetBtn}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmTarget && (
        <div
          ref={deleteModalRef}
          className="fixed inset-0 z-50 grid place-items-center bg-bg/[.78] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-title"
          data-testid="admin-delete-confirm-modal"
        >
          <div className={`${card} w-full max-w-sm max-h-full overflow-y-auto`}>
            <h3 id="admin-delete-title" className={`${heading} text-base`}>
              <AlertTriangle className="h-5 w-5 shrink-0 text-danger" aria-hidden /> {t.deleteModalTitle}
            </h3>
            <div className="space-y-1.5 text-sm">
              <p data-testid="admin-delete-confirm-name" className="break-words">
                {t.deleteConfirmPrefix} <strong>{confirmTarget.displayName}</strong>{' '}
                <span className="text-fg-muted">(@{confirmTarget.username})</span>?
              </p>
              <p className="truncate text-xs text-fg-muted">{confirmTarget.id}</p>
              <p className="text-danger">{t.deleteCascadeNote}</p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button disabled={deleting} onClick={() => setConfirmTarget(null)} data-testid="admin-delete-cancel-btn">
                {t.cancelBtn}
              </Button>
              <Button variant="danger" busy={deleting} onClick={() => void confirmDelete()} data-testid="admin-delete-confirm-btn">
                <Trash2 className="h-4 w-4" aria-hidden /> {t.deleteBtn}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
