import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Eye, EyeOff, KeyRound, LogIn, LogOut, RefreshCw, Save, Shield, Zap, Trash2, Loader2 } from 'lucide-react';
import { GOOGLE_CLIENT_ID } from '../config/google';

// Lazy-loaded page for /admin (no 3D bundle). Texts are Vietnamese-only on purpose: owner-only tool.

const TOKEN_KEY = 'masoi_admin_token';
const WORKERS_AI_DEFAULT_MODEL = '@cf/aisingapore/gemma-sea-lion-v4-27b-it'; // keep equal to DEFAULT_WORKERS_AI_MODEL (adminApi.test checks)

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
const MODE_LABEL = { solo: 'Solo', online: 'Online' } as const;
const KIND_LABEL = { night: 'Đêm', vote: 'Vote', chat: 'Chat' } as const;
const clock = (t: number) => new Date(t).toLocaleTimeString('vi-VN', { hour12: false });

async function api<T = any>(path: string, token: string | null, method = 'GET', body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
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
  autoComplete,
  testId,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  ariaLabel: string;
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
        aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        title={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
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

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY));
  const [status, setStatus] = useState<{ configured: boolean; recoveryHint: string } | null>(null);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showRecover, setShowRecover] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const googleRef = useRef<HTMLDivElement>(null);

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

  const saveToken = (t: string | null) => {
    setToken(t);
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  };

  const explain = (r: { status: number; data: any }) =>
    r.status === 429 ? `Bị khóa, thử lại sau ${Math.ceil((r.data.retryAfterSec ?? 60) / 60)} phút.` : r.data?.error || 'Lỗi.';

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
    [newPassword]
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

  if (token) return <Panel token={token} onLogout={() => saveToken(null)} onNewToken={saveToken} />;

  return (
    <main className="min-h-dvh grid place-items-center bg-wood-950 p-4 text-parchment-100">
      <div className="w-full max-w-sm rounded-2xl border border-wood-border bg-wood-900 p-5 space-y-4">
        <h1 className="flex items-center gap-2 text-lg font-bold">
          <Shield className="h-5 w-5 text-gold-400" aria-hidden /> Admin
        </h1>
        <form onSubmit={login} className="space-y-3">
          <input className={input} value="admin" readOnly aria-label="Tên đăng nhập" autoComplete="username" />
          <PasswordInput
            placeholder="Mật khẩu"
            ariaLabel="Mật khẩu"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            testId="admin-password"
          />
          <button className={`${primaryBtn} w-full`} disabled={busy || !password} title="Đăng nhập" aria-label="Đăng nhập" data-testid="admin-login-btn">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />} Đăng nhập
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
          title={status?.configured ? 'Quên mật khẩu' : 'Đặt mật khẩu'}
          aria-label={status?.configured ? 'Quên mật khẩu' : 'Đặt mật khẩu'}
          data-testid="admin-recover-toggle"
        >
          <KeyRound className="h-4 w-4" /> {status?.configured === false ? 'Đặt mật khẩu' : 'Quên mật khẩu'}
        </button>
        {showRecover && (
          <div className="space-y-3 border-t border-wood-border pt-3">
            <PasswordInput
              placeholder="Mật khẩu mới (≥ 10 ký tự)"
              ariaLabel="Mật khẩu mới"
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

function Panel({ token, onLogout, onNewToken }: { token: string; onLogout: () => void; onNewToken: (t: string) => void }) {
  const [s, setS] = useState<PublicSettings | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [workersAi, setWorkersAi] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [note, setNote] = useState('');
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState('');
  const [pw, setPw] = useState({ open: false, old: '', next: '' });

  const load = useCallback(async () => {
    const r = await api('/api/admin/ai', token);
    if (r.status === 401) return onLogout();
    if (r.data?.settings) {
      setS(r.data.settings);
      setUsage(r.data.usage);
      setWorkersAi(Boolean(r.data.workersAiAvailable));
    }
  }, [token, onLogout]);
  useEffect(() => void load(), [load]);
  // Live view of the call log: refresh only the usage block so unsaved form edits are never overwritten.
  const loadUsage = useCallback(async () => {
    const r = await api('/api/admin/ai', token);
    if (r.data?.usage) setUsage(r.data.usage);
  }, [token]);
  useEffect(() => {
    const id = window.setInterval(() => void loadUsage(), 8000);
    return () => window.clearInterval(id);
  }, [loadUsage]);

  if (!s) return <main className="min-h-dvh grid place-items-center bg-wood-950 text-parchment-muted">…</main>;
  const set = <K extends keyof PublicSettings>(k: K, v: PublicSettings[K]) => setS({ ...s, [k]: v });

  // Exactly what Save sends; Thử sends the same, so it always tests what is on screen.
  const formPayload = () => {
    const { apiKeySet: _k, ...rest } = s;
    return { ...rest, ...(clearKey ? { apiKey: '' } : apiKey ? { apiKey } : {}) };
  };

  const save = async () => {
    setBusy('save');
    setNote('');
    const r = await api('/api/admin/ai', token, 'PUT', formPayload());
    setBusy('');
    if (r.status === 401) return onLogout();
    if (r.data?.ok) {
      setS(r.data.settings);
      setApiKey('');
      setClearKey(false);
      setNote('Đã lưu');
      void load();
    } else setNote(r.data?.error ? `Sai: ${r.data.error}` : 'Lỗi');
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
    const r = await api('/api/admin/password', token, 'POST', { oldPassword: pw.old, newPassword: pw.next });
    if (r.data?.token) {
      onNewToken(r.data.token);
      setPw({ open: false, old: '', next: '' });
      setNote('Đã đổi mật khẩu');
    } else setNote(r.data?.error || 'Lỗi');
  };

  return (
    <main className="min-h-dvh bg-wood-950 p-4 text-parchment-100">
      <div className="mx-auto w-full max-w-xl space-y-4">
        <header className="flex items-center gap-2">
          <h1 className="flex items-center gap-2 text-lg font-bold flex-1">
            <Shield className="h-5 w-5 text-gold-400" aria-hidden /> Admin
          </h1>
          <button className={iconBtn} title="Đổi mật khẩu" aria-label="Đổi mật khẩu" onClick={() => setPw((p) => ({ ...p, open: !p.open }))} data-testid="admin-pw-toggle">
            <KeyRound className="h-4 w-4" />
          </button>
          <button className={iconBtn} title="Đăng xuất" aria-label="Đăng xuất" onClick={onLogout} data-testid="admin-logout-btn">
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        {pw.open && (
          <form onSubmit={changePassword} className="rounded-2xl border border-wood-border bg-wood-900 p-4 space-y-3">
            <PasswordInput
              placeholder="Mật khẩu cũ"
              ariaLabel="Mật khẩu cũ"
              autoComplete="current-password"
              value={pw.old}
              onChange={(v) => setPw({ ...pw, old: v })}
            />
            <PasswordInput
              placeholder="Mật khẩu mới (≥ 10 ký tự)"
              ariaLabel="Mật khẩu mới"
              autoComplete="new-password"
              value={pw.next}
              onChange={(v) => setPw({ ...pw, next: v })}
            />
            <button className={primaryBtn} title="Lưu mật khẩu" aria-label="Lưu mật khẩu" disabled={pw.next.length < 10 || !pw.old}>
              <Save className="h-4 w-4" /> Lưu
            </button>
          </form>
        )}

        <section className="rounded-2xl border border-wood-border bg-wood-900 p-4 space-y-3" aria-label="AI">
          <h2 className="text-sm font-bold text-parchment-200">Bot AI</h2>
          <div className="flex flex-wrap gap-x-6">
            <Toggle checked={s.enabled} onChange={(v) => set('enabled', v)} label="Bật" />
            <Toggle checked={s.solo} onChange={(v) => set('solo', v)} label="Solo" />
            <Toggle checked={s.online} onChange={(v) => set('online', v)} label="Online" />
          </div>

          <Field label="Nhà cung cấp">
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
                <option value="workers_ai">Cloudflare Workers AI (Free 10k/ngày)</option>
                <option value="openai">Endpoint chuẩn OpenAI</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-parchment-200" aria-hidden />
            </div>
          </Field>
          {s.provider === 'workers_ai' && !workersAi && <p className="text-xs text-gold-400">Chưa có binding AI ở server này.</p>}
          <Field label="Model">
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
              <Field label="Base URL">
                <input className={input} value={s.baseUrl} placeholder="https://…/v1" onChange={(e) => set('baseUrl', e.target.value)} data-testid="admin-baseurl" />
              </Field>
              <Field label="API key">
                <div className="flex gap-2">
                  <input
                    className={input}
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    placeholder={s.apiKeySet && !clearKey ? '•••• đã lưu' : 'chưa có'}
                    onChange={(e) => setApiKey(e.target.value)}
                    data-testid="admin-apikey"
                  />
                  {s.apiKeySet && (
                    <button type="button" className={iconBtn} title="Xóa key" aria-label="Xóa key" onClick={() => setClearKey((v) => !v)} aria-pressed={clearKey}>
                      <Trash2 className={`h-4 w-4 ${clearKey ? 'text-blood-500' : ''}`} />
                    </button>
                  )}
                </div>
              </Field>
            </>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Field label="Timeout (s)">
              <NumInput value={Math.round(s.timeoutMs / 1000)} min={1} max={15} onChange={(n) => set('timeoutMs', n * 1000)} testId="admin-timeout" />
            </Field>
            <Field label="Lượt/ngày">
              <NumInput value={s.dailyLimit} min={0} max={100000} onChange={(n) => set('dailyLimit', n)} testId="admin-daily" />
            </Field>
            <Field label="Lượt/ván">
              <NumInput value={s.perMatchLimit} min={0} max={10000} onChange={(n) => set('perMatchLimit', n)} testId="admin-permatch" />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button className={primaryBtn} onClick={save} disabled={busy !== ''} title="Lưu" aria-label="Lưu" data-testid="admin-save-btn">
              {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Lưu
            </button>
            <button className={iconBtn} onClick={runTest} disabled={busy !== ''} title="Thử kết nối" aria-label="Thử kết nối" data-testid="admin-test-btn">
              {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />} Thử
            </button>
            {(note || test) && (
              <div className="flex flex-wrap items-center gap-2">
                {note && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                      note.startsWith('Sai:') || note === 'Lỗi'
                        ? 'border-blood-500/40 bg-blood-500/10 text-rose-300'
                        : 'border-forest-500/40 bg-forest-500/15 text-emerald-300'
                    }`}
                    data-testid="admin-note"
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${note.startsWith('Sai:') || note === 'Lỗi' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                    {note}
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
                        : `Lỗi · ${test.model ?? ''} · ${((test.ms ?? 0) / 1000).toFixed(1)}s`}
                    </div>
                    <div className="mt-0.5 break-words text-parchment-100/90">{test.ok ? `“${test.sample}”` : test.error}</div>
                  </div>
                )}
              </div>
            )}
          </div>

          {usage && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-wood-border pt-3 text-xs text-parchment-200" data-testid="admin-usage">
              <dt className="whitespace-nowrap">Hôm nay ({usage.day})</dt>
              <dd className="text-parchment-100">
                {usage.calls ?? 0} lượt gọi ({usage.ok ?? 0} OK · {usage.fail ?? 0} lỗi) · {usage.tokIn}+{usage.tokOut} token
                <div className="text-parchment-200/75" data-testid="admin-quota-note">
                  Hạn mức {usage.count}{s.dailyLimit > 0 ? ` / ${s.dailyLimit}` : ''} đếm theo lô 5 lượt giữ chỗ nên thường cao hơn số lượt gọi thật.
                </div>
              </dd>
              <dt className="whitespace-nowrap">Lỗi gần nhất</dt>
              <dd
                className={`break-words ${usage.lastError ? 'text-amber-300/90' : 'text-parchment-200/75'}`}
                data-testid="admin-last-error"
              >
                {usage.lastError ? `${new Date(usage.lastError.at).toLocaleTimeString('vi-VN', { hour12: false })} · ${usage.lastError.msg}` : '—'}
              </dd>
            </dl>
          )}

          {usage && (
            <div className="border-t border-wood-border pt-3 text-xs text-parchment-200" data-testid="admin-call-log">
              <div className="mb-1.5 flex items-center justify-between">
                <span>Nhật ký {Math.min(20, usage.log?.length ?? 0)} lượt gần nhất</span>
                <button className={iconBtn} onClick={() => void loadUsage()} title="Làm mới" aria-label="Làm mới" data-testid="admin-log-refresh">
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
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-label="Rơi về logic cũ" />
                      )}
                      <span className="tabular-nums text-parchment-200/75">{clock(e.at)}</span>
                      <span className="text-parchment-100">
                        {MODE_LABEL[e.mode]} · {KIND_LABEL[e.kind]}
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
      </div>
    </main>
  );
}
