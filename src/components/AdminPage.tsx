import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, ChevronDown, Eye, EyeOff, KeyRound, Loader2, LogIn, LogOut, RefreshCw, Save, Search, Shield, Trash2, Users, X, Zap } from 'lucide-react';
import { GOOGLE_CLIENT_ID } from '../config/google';
import { useFocusTrap } from '../hooks/useFocusTrap';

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
    providerWorkersAi: 'Cloudflare Workers AI (Free 10k/ngày)',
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
    perMatchLimitLabel: 'Lượt/ván',
    testBtn: 'Thử',
    testAria: 'Thử kết nối',
    todayLabel: (day: string) => `Hôm nay (${day})`,
    callsSummary: (calls: number, ok: number, fail: number, tokIn: number, tokOut: number) =>
      `${calls} lượt gọi (${ok} OK · ${fail} lỗi) · ${tokIn}+${tokOut} token`,
    quotaNote: (count: number, dailyLimit: number) =>
      `Hạn mức ${count}${dailyLimit > 0 ? ` / ${dailyLimit}` : ''} đếm theo lô 5 lượt giữ chỗ nên thường cao hơn số lượt gọi thật.`,
    lastErrorLabel: 'Lỗi gần nhất',
    recentLogTitle: (n: number) => `Nhật ký ${n} lượt gần nhất`,
    refreshAria: 'Làm mới',
    fallbackAria: 'Rơi về logic cũ',
    kindLabel: { night: 'Đêm', vote: 'Vote', chat: 'Chat' } as const,
    accountsSectionAria: 'Tài khoản',
    accountsSearchPlaceholder: 'Tìm tên, username, id…',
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
    closeAria: 'Đóng',
    deleteConfirmPrefix: 'Xóa vĩnh viễn',
    deleteCascadeNote: 'Bạn bè, lời mời và lịch sử đấu của tài khoản này cũng bị xóa.',
    cancelBtn: 'Hủy',
    deleteBtn: 'Xóa',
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
    providerWorkersAi: 'Cloudflare Workers AI (Free 10k/day)',
    providerOpenai: 'OpenAI-compatible endpoint',
    workersAiMissing: 'Workers AI binding is not configured on this server.',
    modelLabel: 'Model',
    baseUrlLabel: 'Base URL',
    apiKeyLabel: 'API key',
    apiKeySavedPlaceholder: '•••• saved',
    apiKeyEmptyPlaceholder: 'not set',
    clearKeyAria: 'Clear key',
    timeoutLabel: 'Timeout (s)',
    dailyLimitLabel: 'Daily limit',
    perMatchLimitLabel: 'Per-match limit',
    testBtn: 'Test',
    testAria: 'Test connection',
    todayLabel: (day: string) => `Today (${day})`,
    callsSummary: (calls: number, ok: number, fail: number, tokIn: number, tokOut: number) =>
      `${calls} calls (${ok} OK · ${fail} failed) · ${tokIn}+${tokOut} tokens`,
    quotaNote: (count: number, dailyLimit: number) =>
      `Quota ${count}${dailyLimit > 0 ? ` / ${dailyLimit}` : ''} reserves calls in chunks of 5, so it reads higher than actual calls.`,
    lastErrorLabel: 'Last error',
    recentLogTitle: (n: number) => `Last ${n} calls`,
    refreshAria: 'Refresh',
    fallbackAria: 'Fell back to scripted logic',
    kindLabel: { night: 'Night', vote: 'Vote', chat: 'Chat' } as const,
    accountsSectionAria: 'Accounts',
    accountsSearchPlaceholder: 'Search name, username, id…',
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
    closeAria: 'Close',
    deleteConfirmPrefix: 'Permanently delete',
    deleteCascadeNote: 'Friends, requests, and match history for this account will also be removed.',
    cancelBtn: 'Cancel',
    deleteBtn: 'Delete',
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
}
interface CallLog {
  at: number;
  mode: 'solo' | 'online';
  kind: 'night' | 'vote' | 'chat';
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
  hasGoogle: boolean;
}
const MODE_LABEL = { solo: 'Solo', online: 'Online' } as const;
const formatClock = (t: number, lang: AdminLang) =>
  new Date(t).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', { hour12: false });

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
  return { status: res.status, data };
}

const input =
  'w-full rounded-lg bg-wood-950 border border-wood-border px-3 py-2 text-sm text-parchment-100 placeholder:text-parchment-200/75 outline-none focus:border-wood-border-active';
const iconBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg px-3 min-h-11 text-sm font-semibold border border-wood-border bg-wood-800 text-parchment-100 hover:border-wood-border-active disabled:opacity-50';
const primaryBtn = `${iconBtn} !bg-ember-600 !text-white !border-transparent disabled:opacity-75`;

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-parchment-200 cursor-pointer min-h-11">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="relative h-6 w-11 rounded-full bg-wood-700 transition peer-checked:bg-forest-500 peer-focus-visible:ring-2 ring-gold-400 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-parchment-100 after:transition peer-checked:after:translate-x-5" />
      {label}
    </label>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-parchment-200 space-y-1">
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
        className={`${input} pr-10`}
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
        className="absolute right-1 top-1/2 -translate-y-1/2 grid place-items-center h-9 w-9 rounded-md text-parchment-200/80 hover:text-parchment-100"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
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
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  return (
    <input
      className={input}
      style={{ colorScheme: 'dark' }}
      type="text"
      inputMode="numeric"
      value={draft}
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
        const n = draft === '' ? min : Math.max(min, max !== undefined ? Math.min(max, Number(draft)) : Number(draft));
        setDraft(String(n));
        onChange(n);
      }}
      data-testid={testId}
    />
  );
}

function LangToggleButton({ lang, onToggle }: { lang: AdminLang; onToggle: () => void }) {
  const t = ADMIN_TEXT[lang];
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={t.switchLangAria}
      title={t.switchLangAria}
      data-testid="admin-lang-toggle"
      className={`${iconBtn} px-2.5 text-xs font-bold uppercase tracking-wider`}
    >
      {lang === 'vi' ? 'VI' : 'EN'}
    </button>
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
      gid.renderButton(googleRef.current, { theme: 'filled_black', size: 'large', text: 'signin_with' });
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
    <main className="min-h-dvh grid place-items-center bg-wood-950 p-4 text-parchment-100">
      <div className="w-full max-w-sm rounded-2xl border border-wood-border bg-wood-900 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-lg font-bold">
            <Shield className="h-5 w-5 text-gold-400" aria-hidden /> Admin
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
          <button className={`${primaryBtn} w-full`} disabled={busy || !password} title={t.loginBtn} aria-label={t.loginBtn} data-testid="admin-login-btn">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />} {t.loginBtn}
          </button>
        </form>
        {msg && (
          <p role="alert" className="text-sm text-blood-500" data-testid="admin-msg">
            {msg}
          </p>
        )}
        <button
          type="button"
          className="inline-flex items-center gap-2 text-xs text-parchment-100/90 hover:text-gold-400 underline-offset-4 hover:underline min-h-[44px]"
          onClick={() => setShowRecover((v) => !v)}
          title={status?.configured ? t.forgotPassword : t.setPassword}
          aria-label={status?.configured ? t.forgotPassword : t.setPassword}
          data-testid="admin-recover-toggle"
        >
          <KeyRound className="h-4 w-4" /> {status?.configured === false ? t.setPassword : t.forgotPassword}
        </button>
        {showRecover && (
          <div className="space-y-3 border-t border-wood-border pt-3">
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
            <p className="text-xs text-parchment-200/80">Google: {status?.recoveryHint ?? '…'}</p>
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
  const [tab, setTab] = useState<'ai' | 'accounts'>('ai');
  const [s, setS] = useState<PublicSettings | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [workersAi, setWorkersAi] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState('');
  const [pw, setPw] = useState({ open: false, old: '', next: '' });
  const [loadFailed, setLoadFailed] = useState(false);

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
      <main className="min-h-dvh grid place-content-center justify-items-center gap-3 bg-wood-950 text-parchment-muted">
        {loadFailed ? (
          <>
            <p role="alert">{t.errorGeneric}</p>
            <div className="flex gap-2">
              <button className={iconBtn} title={t.refreshAria} aria-label={t.refreshAria} onClick={() => void load()} data-testid="admin-retry-btn">
                <RefreshCw className="h-4 w-4" />
              </button>
              <button className={iconBtn} title={t.logoutAria} aria-label={t.logoutAria} onClick={onLogout}>
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </>
        ) : (
          '…'
        )}
      </main>
    );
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
      setNote({ kind: 'err', text: r.data?.error ? `${t.saveErrorPrefix}: ${r.data.error}` : t.errorShort });
    }
  };

  const runTest = async () => {
    setBusy('test');
    setTest(null);
    const r = await api('/api/admin/ai/test', token, 'POST', formPayload());
    setBusy('');
    if (r.status === 401) return onLogout();
    setTest(r.data);
    void loadUsage(); // usage only: reloading the settings would wipe the unsaved form that was just tested
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return; // a second submit would use the token the first one revokes
    setBusy('pw');
    const r = await api('/api/admin/password', token, 'POST', { oldPassword: pw.old, newPassword: pw.next });
    setBusy('');
    setTab('ai'); // the result note lives on that tab
    if (r.data?.token) {
      onNewToken(r.data.token);
      setPw({ open: false, old: '', next: '' });
      setNote({ kind: 'ok', text: t.passwordChanged });
    } else setNote({ kind: 'err', text: r.data?.error || t.errorShort });
  };

  return (
    <main className="min-h-dvh bg-wood-950 p-4 text-parchment-100">
      <div className="mx-auto w-full max-w-xl space-y-4">
        <header className="flex items-center gap-2">
          <h1 className="flex items-center gap-2 text-lg font-bold flex-1">
            <Shield className="h-5 w-5 text-gold-400" aria-hidden /> Admin
          </h1>
          <LangToggleButton lang={lang} onToggle={onToggleLang} />
          <button className={iconBtn} title={t.changePasswordAria} aria-label={t.changePasswordAria} onClick={() => setPw((p) => ({ ...p, open: !p.open }))} data-testid="admin-pw-toggle">
            <KeyRound className="h-4 w-4" />
          </button>
          <button className={iconBtn} title={t.logoutAria} aria-label={t.logoutAria} onClick={onLogout} data-testid="admin-logout-btn">
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        {pw.open && (
          <form onSubmit={changePassword} className="rounded-2xl border border-wood-border bg-wood-900 p-4 space-y-3">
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
            <button className={primaryBtn} title={t.savePasswordAria} aria-label={t.savePasswordAria} disabled={pw.next.length < 10 || !pw.old || busy !== ''}>
              <Save className="h-4 w-4" /> {t.saveBtn}
            </button>
          </form>
        )}

        <nav className="grid grid-cols-2 gap-2 rounded-xl border border-wood-border bg-wood-900 p-1" role="tablist" aria-label={t.adminNavAria}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ai'}
            onClick={() => setTab('ai')}
            data-testid="admin-tab-ai"
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 min-h-11 text-sm font-semibold transition ${
              tab === 'ai' ? 'bg-ember-600 text-white' : 'text-parchment-200 hover:text-parchment-100'
            }`}
          >
            <Bot className="h-4 w-4" aria-hidden /> {t.tabAi}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'accounts'}
            onClick={() => setTab('accounts')}
            data-testid="admin-tab-accounts"
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 min-h-11 text-sm font-semibold transition ${
              tab === 'accounts' ? 'bg-ember-600 text-white' : 'text-parchment-200 hover:text-parchment-100'
            }`}
          >
            <Users className="h-4 w-4" aria-hidden /> {t.tabAccounts}
          </button>
        </nav>

        {tab === 'accounts' ? (
          <AccountsTab lang={lang} token={token} onLogout={onLogout} />
        ) : (
        <section className="rounded-2xl border border-wood-border bg-wood-900 p-4 space-y-3" aria-label="AI">
          <h2 className="text-sm font-bold text-parchment-200">{t.tabAi}</h2>
          <div className="flex flex-wrap gap-x-6">
            <Toggle checked={s.enabled} onChange={(v) => set('enabled', v)} label={t.toggleEnabled} />
            <Toggle checked={s.solo} onChange={(v) => set('solo', v)} label={t.toggleSolo} />
            <Toggle checked={s.online} onChange={(v) => set('online', v)} label={t.toggleOnline} />
          </div>

          <Field label={t.providerLabel}>
            <div className="relative">
              <select
                className={`${input} appearance-none pr-9 truncate`}
                value={s.provider}
                onChange={(e) => {
                  const next = e.target.value as PublicSettings['provider'];
                  const nextModel =
                    next === 'openai'
                      ? s.model === WORKERS_AI_DEFAULT_MODEL
                        ? ''
                        : s.model
                      : !s.model || s.model === 'gpt-4o-mini'
                        ? WORKERS_AI_DEFAULT_MODEL
                        : s.model;
                  setS({ ...s, provider: next, model: nextModel });
                }}
                data-testid="admin-provider"
              >
                <option value="workers_ai">{t.providerWorkersAi}</option>
                <option value="openai">{t.providerOpenai}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-parchment-200" aria-hidden />
            </div>
          </Field>
          {s.provider === 'workers_ai' && !workersAi && <p className="text-xs text-gold-400">{t.workersAiMissing}</p>}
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
                    className={input}
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    placeholder={s.apiKeySet && !clearKey ? t.apiKeySavedPlaceholder : t.apiKeyEmptyPlaceholder}
                    onChange={(e) => setApiKey(e.target.value)}
                    data-testid="admin-apikey"
                  />
                  {s.apiKeySet && (
                    <button type="button" className={iconBtn} title={t.clearKeyAria} aria-label={t.clearKeyAria} onClick={() => setClearKey((v) => !v)} aria-pressed={clearKey}>
                      <Trash2 className={`h-4 w-4 ${clearKey ? 'text-blood-500' : ''}`} />
                    </button>
                  )}
                </div>
              </Field>
            </>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Field label={t.timeoutLabel}>
              <NumInput value={Math.round(s.timeoutMs / 1000)} min={1} max={15} onChange={(n) => set('timeoutMs', n * 1000)} testId="admin-timeout" />
            </Field>
            <Field label={t.dailyLimitLabel}>
              <NumInput value={s.dailyLimit} min={0} max={100000} onChange={(n) => set('dailyLimit', n)} testId="admin-daily" />
            </Field>
            <Field label={t.perMatchLimitLabel}>
              <NumInput value={s.perMatchLimit} min={0} max={10000} onChange={(n) => set('perMatchLimit', n)} testId="admin-permatch" />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button className={primaryBtn} onClick={save} disabled={busy !== ''} title={t.saveBtn} aria-label={t.saveBtn} data-testid="admin-save-btn">
              {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {t.saveBtn}
            </button>
            <button className={iconBtn} onClick={runTest} disabled={busy !== ''} title={t.testAria} aria-label={t.testAria} data-testid="admin-test-btn">
              {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} {t.testBtn}
            </button>
            {(note || test) && (
              <div className="flex flex-wrap items-center gap-2">
                {note && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                      note.kind === 'err'
                        ? 'border-blood-500/40 bg-blood-500/10 text-rose-300'
                        : 'border-forest-500/40 bg-forest-500/15 text-emerald-300'
                    }`}
                    data-testid="admin-note"
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${note.kind === 'err' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                    {note.text}
                  </span>
                )}
                {test && (
                  <div
                    className={`min-w-0 max-w-full rounded-md border px-3 py-1.5 text-xs ${
                      test.ok
                        ? 'border-forest-500/40 bg-forest-500/15 text-emerald-300'
                        : 'border-blood-500/40 bg-blood-500/10 text-rose-300'
                    }`}
                    role="status"
                    data-testid="admin-test-result"
                  >
                    <div className="font-medium">
                      {test.ok
                        ? `OK · ${test.provider === 'openai' ? 'OpenAI' : 'Workers AI'} · ${test.model} · ${((test.ms ?? 0) / 1000).toFixed(1)}s · ${test.tin ?? 0}/${test.tout ?? 0} token`
                        : `${t.errorShort} · ${test.model ?? ''} · ${((test.ms ?? 0) / 1000).toFixed(1)}s`}
                    </div>
                    <div className="mt-0.5 break-words text-parchment-100/90">{test.ok ? `“${test.sample}”` : test.error}</div>
                  </div>
                )}
              </div>
            )}
          </div>

          {usage && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-wood-border pt-3 text-xs text-parchment-200" data-testid="admin-usage">
              <dt className="whitespace-nowrap">{t.todayLabel(usage.day)}</dt>
              <dd className="text-parchment-100">
                {t.callsSummary(usage.calls ?? 0, usage.ok ?? 0, usage.fail ?? 0, usage.tokIn, usage.tokOut)}
                <div className="text-parchment-200/75" data-testid="admin-quota-note">
                  {t.quotaNote(usage.count, s.dailyLimit)}
                </div>
              </dd>
              <dt className="whitespace-nowrap">{t.lastErrorLabel}</dt>
              <dd
                className={`break-words ${usage.lastError ? 'text-amber-300/90' : 'text-parchment-200/75'}`}
                data-testid="admin-last-error"
              >
                {usage.lastError ? `${formatClock(usage.lastError.at, lang)} · ${usage.lastError.msg}` : '—'}
              </dd>
            </dl>
          )}

          {usage && (
            <div className="border-t border-wood-border pt-3 text-xs text-parchment-200" data-testid="admin-call-log">
              <div className="mb-1.5 flex items-center justify-between">
                <span>{t.recentLogTitle(Math.min(20, usage.log?.length ?? 0))}</span>
                <button className={iconBtn} onClick={() => void loadUsage()} title={t.refreshAria} aria-label={t.refreshAria} data-testid="admin-log-refresh">
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              {usage.log?.length ? (
                <ul className="space-y-1">
                  {[...usage.log].reverse().map((e, i) => (
                    <li key={`${e.at}-${i}`} className="flex items-start gap-2" data-testid="admin-log-row" data-ok={e.ok ? '1' : '0'}>
                      {e.ok ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-label="OK" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-label={t.fallbackAria} />
                      )}
                      <span className="tabular-nums text-parchment-200/75">{formatClock(e.at, lang)}</span>
                      <span className="text-parchment-100">
                        {MODE_LABEL[e.mode]} · {t.kindLabel[e.kind]}
                      </span>
                      <span className="tabular-nums text-parchment-200/75">{e.ms}ms</span>
                      {!e.ok && <span className="min-w-0 break-words text-amber-300/90">{e.reason}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-parchment-200/75">—</p>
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
    <section className="rounded-2xl border border-wood-border bg-wood-900 p-4 space-y-3" aria-label={t.accountsSectionAria}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-parchment-200/75" aria-hidden />
          <input
            type="search"
            className={`${input} pl-9 min-h-11`}
            placeholder={t.accountsSearchPlaceholder}
            aria-label={t.accountsSearchAria}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="admin-accounts-search"
          />
        </div>
        <span className="text-xs font-medium text-parchment-200 tabular-nums whitespace-nowrap" data-testid="admin-accounts-count">
          {query.trim() ? `${total} / ${totalAll}` : t.accountsCount(total)}
        </span>
        <button
          type="button"
          className={iconBtn}
          onClick={() => void fetchAccounts(query)}
          disabled={loading}
          title={t.refreshAria}
          aria-label={t.refreshAria}
          data-testid="admin-accounts-refresh"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-blood-500/40 bg-blood-500/10 px-3 py-2 text-xs text-rose-300"
          data-testid="admin-accounts-error"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-forest-500/40 bg-forest-500/15 px-3 py-2 text-xs text-emerald-300"
          data-testid="admin-accounts-notice"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{notice}</span>
        </div>
      )}

      {loading && accounts.length === 0 ? (
        <p className="py-6 text-center text-xs text-parchment-200/75">{t.accountsLoading}</p>
      ) : accounts.length === 0 ? (
        <p className="py-6 text-center text-xs text-parchment-200/75" data-testid="admin-accounts-empty">
          {t.accountsEmpty}
        </p>
      ) : (
        <ul className="divide-y divide-wood-border rounded-xl border border-wood-border bg-wood-950/60" data-testid="admin-accounts-list">
          {accounts.map((acc) => (
            <li
              key={acc.id}
              className="flex items-center gap-3 px-3 py-2.5"
              data-testid="admin-account-row"
              data-account-id={acc.id}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="shrink-0 text-base leading-none" aria-hidden>{acc.avatar}</span>
                  <span className="truncate text-sm font-semibold text-parchment-100">{acc.displayName}</span>
                  {acc.hasGoogle && (
                    <span className="shrink-0 rounded border border-wood-border px-1.5 py-0.5 text-[10px] font-semibold text-parchment-200">
                      Google
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-parchment-200/80">
                  @{acc.username} · {acc.id}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-parchment-200/75 tabular-nums">
                  <span>ELO {acc.elo}</span>
                  <span>{t.winsOfMatches(acc.wins, acc.matchesPlayed)}</span>
                  <span>{new Date(acc.createdAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN')}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTarget(acc)}
                title={t.deleteAccountTitle(acc.displayName)}
                aria-label={t.deleteAccountTitle(acc.displayName)}
                data-testid={`admin-delete-btn-${acc.id}`}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-wood-border bg-wood-800 text-rose-400 hover:border-blood-500/60 hover:bg-blood-500/15"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {confirmTarget && (
        <div
          ref={deleteModalRef}
          className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-title"
          data-testid="admin-delete-confirm-modal"
        >
          <div className="w-full max-w-sm rounded-2xl border border-wood-border bg-wood-900 p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <h3 id="admin-delete-title" className="flex items-center gap-2 text-base font-bold text-parchment-100">
                <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" aria-hidden /> {t.deleteModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => !deleting && setConfirmTarget(null)}
                aria-label={t.closeAria}
                className="grid h-9 w-9 place-items-center rounded-lg text-parchment-200/80 hover:text-parchment-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-sm text-parchment-200">
              <p data-testid="admin-delete-confirm-name" className="break-words">
                {t.deleteConfirmPrefix} <strong className="text-parchment-100">{confirmTarget.displayName}</strong>{' '}
                <span className="text-parchment-200/80">(@{confirmTarget.username})</span>?
              </p>
              <p className="truncate text-xs text-parchment-200/75">{confirmTarget.id}</p>
              <p className="text-xs text-rose-300/90">{t.deleteCascadeNote}</p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className={iconBtn}
                disabled={deleting}
                onClick={() => setConfirmTarget(null)}
                data-testid="admin-delete-cancel-btn"
              >
                {t.cancelBtn}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                data-testid="admin-delete-confirm-btn"
                className="inline-flex items-center justify-center gap-2 rounded-lg px-4 min-h-11 text-sm font-semibold bg-blood-500 text-white hover:bg-blood-500/90 disabled:opacity-60"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} {t.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
