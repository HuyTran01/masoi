// /admin "Góp ý" tab. Everything a player typed is rendered as React text, never as markup or a link.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { Button, IconButton } from './ui/Button';

type Lang = 'vi' | 'en';
type Api = <T = any>(path: string, token: string | null, method?: string, body?: unknown) => Promise<{ status: number; data: T }>;
interface Item { id: string; at: number; text: string; name: string | null; same: number; info: Record<string, string> }
type Status = 'new' | 'approved';

export const FEEDBACK_TAB = { vi: 'Góp ý', en: 'Feedback' };

const TEXT = {
  vi: {
    status: { new: 'Mới', approved: 'Đã duyệt' },
    refresh: 'Làm mới',
    empty: 'Chưa có góp ý nào.',
    failed: (s: number) => `Lỗi (${s}).`,
    guest: 'Khách',
    where: { home: 'Trang chủ', solo: 'Chơi với máy', online: 'Online', gm: 'Quản trò' } as Record<string, string>,
    more: 'Xem hết',
    less: 'Gập lại',
    approve: 'Duyệt',
    unapprove: 'Bỏ duyệt',
    del: 'Xoá',
    delAll: (n: number) => `Xoá hết của người này (${n})`,
    ask: 'Xoá góp ý này?',
    askAll: (n: number) => `Xoá ${n} góp ý của người này, kể cả mục đã duyệt?`,
    delNew: (n: number) => `Xoá hết mục Mới (${n})`,
    askNew: (n: number) => `Xoá cả ${n} góp ý mới? Mục đã duyệt giữ nguyên.`,
    cancel: 'Huỷ',
    next: 'Xem cũ hơn',
  },
  en: {
    status: { new: 'New', approved: 'Approved' },
    refresh: 'Refresh',
    empty: 'No feedback yet.',
    failed: (s: number) => `Failed (${s}).`,
    guest: 'Guest',
    where: { home: 'Home', solo: 'Solo', online: 'Online', gm: 'Game Master' } as Record<string, string>,
    more: 'Show all',
    less: 'Fold',
    approve: 'Approve',
    unapprove: 'Unapprove',
    del: 'Delete',
    delAll: (n: number) => `Delete all from this sender (${n})`,
    ask: 'Delete this message?',
    askAll: (n: number) => `Delete ${n} messages from this sender, approved ones too?`,
    delNew: (n: number) => `Delete all new (${n})`,
    askNew: (n: number) => `Delete all ${n} new messages? Approved ones stay.`,
    cancel: 'Cancel',
    next: 'Older',
  },
};

/** New-message count for the tab label. */
export function useNewFeedback(api: Api, token: string) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    void api('/api/admin/feedback?status=new', token).then((r) => setCount(Number(r.data?.counts?.new) || 0));
  }, [api, token]);
  return [count, setCount] as const;
}

function Message({ item, lang, approved, busy, onToggle, onDelete }: {
  item: Item; lang: Lang; approved: boolean; busy: boolean; onToggle: () => void; onDelete: (all: boolean) => void;
}) {
  const t = TEXT[lang];
  const long = item.text.length > 240 || item.text.split('\n').length > 4;
  const [open, setOpen] = useState(false);
  const i = item.info;
  const meta = [i.where && (t.where[i.where] ?? i.where), i.device, i.screen, i.lang?.toUpperCase(), i.version].filter(Boolean);
  return (
    <li className="py-3 space-y-2" data-testid="admin-feedback-row">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <bdi className="font-bold break-all">{item.name ?? t.guest}</bdi>
        <span className="text-xs text-fg-muted tabular-nums">{new Date(item.at).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN', { hour12: false })}</span>
      </div>
      <p className={`text-base whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !open ? 'line-clamp-4' : ''}`} data-testid="admin-feedback-text">
        {item.text}
      </p>
      {long && (
        <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="!px-0 !text-sm">
          {open ? t.less : t.more}
        </Button>
      )}
      {meta.length > 0 && <p className="text-xs text-fg-muted [overflow-wrap:anywhere]">{meta.join(' · ')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={onToggle} data-testid="admin-feedback-approve" className="min-h-touch !text-sm">
          {approved ? <Undo2 className="h-4 w-4" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
          {approved ? t.unapprove : t.approve}
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => onDelete(false)} data-testid="admin-feedback-delete" className="!text-sm">
          <Trash2 className="h-4 w-4" aria-hidden /> {t.del}
        </Button>
        {item.same > 1 && (
          <Button variant="danger" disabled={busy} onClick={() => onDelete(true)} data-testid="admin-feedback-delete-sender" className="!text-sm">
            {t.delAll(item.same)}
          </Button>
        )}
      </div>
    </li>
  );
}

export function AdminFeedbackTab({ lang, token, api, onLogout, onNewCount }: {
  lang: Lang; token: string; api: Api; onLogout: () => void; onNewCount: (n: number) => void;
}) {
  const t = TEXT[lang];
  const [status, setStatus] = useState<Status>('new');
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState({ new: 0, approved: 0 });
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<{ path: string; ask: string; preview?: string } | null>(null);
  /** Newest id and count of new ones as the list was opened: "delete all new" reaches no further. */
  const [opened, setOpened] = useState({ upTo: '', n: 0 });
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(Boolean(confirm), dialogRef);

  const seq = useRef(0);
  const load = useCallback(
    async (before?: string) => {
      const mine = ++seq.current;
      setBusy(true);
      setError('');
      const r = await api(`/api/admin/feedback?status=${status}${before ? `&before=${before}` : ''}`, token);
      if (mine !== seq.current) return; // the other list was asked for meanwhile
      setBusy(false);
      if (r.status === 401) return onLogout();
      if (!r.data?.ok) return setError(t.failed(r.status));
      setItems((old) => (before ? [...old, ...r.data.items] : r.data.items));
      setNext(r.data.next);
      setCounts(r.data.counts);
      if (!before && status === 'new') setOpened({ upTo: r.data.items[0]?.id ?? '', n: r.data.counts.new });
      onNewCount(r.data.counts.new);
    },
    [api, token, status, onLogout, onNewCount, t]
  );
  useEffect(() => {
    setItems([]);
    setNext(null);
    void load();
  }, [status]);

  const change = async (path: string, method: string, body?: unknown) => {
    setBusy(true);
    const r = await api(`/api/admin/feedback${path}`, token, method, body);
    setConfirm(null);
    if (r.status === 401) return onLogout();
    await load();
    if (!r.data?.ok) setError(t.failed(r.status));
  };

  return (
    <section className="ui-panel !bg-none p-4 space-y-3" aria-label={FEEDBACK_TAB[lang]}>
      <div className="flex items-center gap-2">
        {(['new', 'approved'] as const).map((s) => (
          <Button key={s} aria-pressed={status === s} onClick={() => setStatus(s)} data-testid={`admin-feedback-${s}`} className="min-h-touch !text-sm">
            {t.status[s]} ({counts[s]})
          </Button>
        ))}
        <IconButton label={t.refresh} disabled={busy} onClick={() => void load()} className="ml-auto" data-testid="admin-feedback-refresh">
          <RefreshCw className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} aria-hidden />
        </IconButton>
      </div>

      {error && (
        <p role="alert" className="text-sm font-bold text-danger">
          {error}
        </p>
      )}
      {!busy && !error && items.length === 0 && <p className="py-6 text-center text-sm text-fg-muted">{t.empty}</p>}
      <ul className="divide-y-2 divide-edge">
        {items.map((item) => (
          <Message
            key={item.id}
            item={item}
            lang={lang}
            approved={status === 'approved'}
            busy={busy}
            onToggle={() => void change(`/${item.id}`, 'POST', { approved: status === 'new' })}
            onDelete={(all) =>
              setConfirm({ path: all ? `/${item.id}/sender` : `/${item.id}`, ask: all ? t.askAll(item.same) : t.ask, preview: item.text })
            }
          />
        ))}
      </ul>
      {next && (
        <Button disabled={busy} onClick={() => void load(next)} data-testid="admin-feedback-next" className="w-full">
          {t.next}
        </Button>
      )}

      {status === 'new' && opened.upTo && items.length > 0 && (
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => setConfirm({ path: `?upTo=${opened.upTo}`, ask: t.askNew(opened.n) })}
          data-testid="admin-feedback-delete-new"
          className="w-full !text-sm"
        >
          <Trash2 className="h-4 w-4" aria-hidden /> {t.delNew(opened.n)}
        </Button>
      )}

      {confirm && (
        <div
          ref={dialogRef}
          className="fixed inset-0 z-50 grid place-items-center bg-bg/[.78] p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="admin-feedback-ask"
          onKeyDown={(e) => e.key === 'Escape' && setConfirm(null)}
        >
          <div className="ui-panel !bg-none p-4 space-y-3 w-full max-w-sm">
            <h3 id="admin-feedback-ask" className="flex items-center gap-2 font-body font-bold">
              <AlertTriangle className="h-5 w-5 shrink-0 text-danger" aria-hidden />
              {confirm.ask}
            </h3>
            {confirm.preview && <p className="text-sm text-fg-muted line-clamp-3 [overflow-wrap:anywhere]">{confirm.preview}</p>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(null)}>{t.cancel}</Button>
              <Button
                variant="danger"
                busy={busy}
                onClick={() => void change(confirm.path, 'DELETE')}
                data-testid="admin-feedback-confirm"
              >
                <Trash2 className="h-4 w-4" aria-hidden /> {t.del}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
