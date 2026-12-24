import { useState } from 'react';
import { Check, Send } from 'lucide-react';
import type { Language } from '../types/game';
import { authHeaders } from '../utils/account';
import { deviceName } from '../utils/deviceName';
import { MENU_TEXT } from '../utils/i18nMenu';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';

declare const __APP_VERSION__: string; // short commit, set by vite.config.ts

const MAX = 1000; // code points, same as the server
const DRAFT = 'masoi_feedback_draft';

const TEXT = {
  vi: {
    title: 'Góp ý',
    label: 'Lỗi gặp phải hoặc điều muốn đổi',
    send: 'Gửi',
    attached: 'Gửi kèm phiên bản, loại máy, cỡ màn, ngôn ngữ và màn đang mở.',
    done: 'Đã gửi, cảm ơn bạn.',
    failed: 'Chưa gửi được, thử lại nhé.',
    tooMany: (t: string) => `Bạn gửi nhiều quá, ${t} nữa gửi được.`,
    busy: (t: string) => `Hòm thư hôm nay đã đầy, ${t} nữa gửi được.`,
    full: 'Hòm thư đang đầy, hôm khác bạn gửi lại nhé.',
    wait: (min: number) => (min < 60 ? `${min} phút` : `${Math.ceil(min / 60)} giờ`),
  },
  en: {
    title: 'Feedback',
    label: 'A bug you hit, or something to change',
    send: 'Send',
    attached: 'Sends the version, device type, screen size, language and the screen you are on.',
    done: 'Sent, thank you.',
    failed: 'Not sent, please try again.',
    tooMany: (t: string) => `Too many messages, you can send again in ${t}.`,
    busy: (t: string) => `The box is full for today, try again in ${t}.`,
    full: 'The box is full, please try another day.',
    wait: (min: number) => (min < 60 ? `${min} min` : `${Math.ceil(min / 60)} h`),
  },
};

const readDraft = () => {
  try {
    return sessionStorage.getItem(DRAFT) ?? '';
  } catch {
    return '';
  }
};
const writeDraft = (v: string) => {
  try {
    if (v) sessionStorage.setItem(DRAFT, v);
    else sessionStorage.removeItem(DRAFT);
  } catch {
    // storage blocked: the words live as long as the sheet
  }
};

export function FeedbackSheet({ lang, where, onClose }: { lang: Language; where: 'home' | 'solo' | 'online' | 'gm'; onClose: () => void }) {
  const t = TEXT[lang];
  const [text, setText] = useState(readDraft);
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const length = [...text].length;
  const ready = Boolean(text.trim()) && length <= MAX;

  const send = async () => {
    if (!ready || state === 'sending') return;
    setState('sending');
    setError('');
    let res: Response | null = null;
    let data: { ok?: boolean; code?: string; retryAfterSec?: number } = {};
    try {
      res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          text,
          info: {
            version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
            device: deviceName(navigator.userAgent, navigator.maxTouchPoints),
            screen: `${window.innerWidth}x${window.innerHeight}`,
            lang,
            where,
          },
        }),
      });
      data = await res.json();
    } catch {
      // offline or a non-JSON error page: handled below, the words stay
    }
    if (res?.ok && data.ok) {
      if (readDraft() === text) writeDraft(''); // not if the sheet was reopened and rewritten meanwhile
      setState('done');
      return;
    }
    setState('idle');
    const time = t.wait(Math.max(1, Math.ceil((data.retryAfterSec ?? 60) / 60)));
    setError(data.code === 'BOX_FULL' ? t.full : data.code === 'BOX_BUSY' ? t.busy(time) : res?.status === 429 ? t.tooMany(time) : t.failed);
  };

  // The count rides in the header: an on-screen keyboard never covers it and it costs no line.
  const title = (
    <>
      {t.title}
      {state !== 'done' && length > MAX - 100 && (
        <span data-testid="feedback-count" className={`ml-2 text-caption tabular-nums ${length > MAX ? 'font-bold text-danger' : 'text-fg-muted'}`}>
          {length}/{MAX}
        </span>
      )}
    </>
  );

  return (
    <Sheet title={title} closeLabel={MENU_TEXT[lang].close} onClose={onClose} data-testid="feedback-sheet">
      {state === 'done' ? (
        <div className="space-y-3 py-2 text-center">
          <p role="status" className="flex items-center justify-center gap-2 text-body font-bold" data-testid="feedback-done">
            <Check className="w-5 h-5 text-calm" strokeWidth={3} aria-hidden />
            {t.done}
          </p>
          <Button onClick={onClose} autoFocus className="w-full">
            {MENU_TEXT[lang].close}
          </Button>
        </div>
      ) : (
        // Tall on phones so the box and Send sit high, above an on-screen keyboard that only overlays the page.
        <div className="space-y-2 max-sm:min-h-[68dvh] max-sm:[@media(max-height:500px)]:min-h-0">
          <div className="flex flex-col gap-2 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-stretch">
            <textarea
              autoFocus
              aria-label={t.label}
              placeholder={t.label}
              data-testid="feedback-text"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                writeDraft(e.target.value);
              }}
              className="w-full min-w-0 h-36 [@media(max-height:500px)]:h-20 [@media(max-height:240px)]:!h-14 [@media(max-height:500px)]:flex-1 resize-none rounded-cut bg-bg border-2 border-fg-muted p-3 text-base text-fg placeholder:text-fg-muted"
            />
            <Button variant="primary" data-testid="feedback-send" busy={state === 'sending'} disabled={!ready} onClick={() => void send()} className="w-full [@media(max-height:500px)]:w-auto [@media(max-height:500px)]:!px-3">
              <Send className="w-5 h-5 shrink-0" aria-hidden />
              {t.send}
            </Button>
          </div>
          {error && (
            <p role="alert" data-testid="feedback-error" className="text-body font-bold text-danger">
              {error}
            </p>
          )}
          {/* Seen whole or not at all: on a sideways phone with the keyboard up it would be cut by the bottom edge. */}
          <p className={`text-caption text-fg-muted ${error ? '[@media(max-height:259px)]:hidden' : '[@media(max-height:199px)]:hidden'}`}>{t.attached}</p>
        </div>
      )}
    </Sheet>
  );
}
