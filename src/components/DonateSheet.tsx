import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import qrUrl from '../assets/donate-qr-techcombank.png';
import { DONATE_ACCOUNT, DONATE_BANK } from '../config/donate';
import type { Language } from '../types/game';
import { MENU_TEXT } from '../utils/i18nMenu';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';

const TEXT = {
  vi: {
    title: 'Ủng hộ',
    line: 'Game miễn phí. Thấy vui thì góp chút tiền nuôi máy chủ nhé.',
    alt: `Mã QR chuyển khoản ${DONATE_BANK}, số tài khoản ${DONATE_ACCOUNT}`,
    hold: 'Hoặc giữ tay vào mã để lưu vào ảnh.',
    save: 'Lưu ảnh',
    copy: 'Chép số tài\u00a0khoản', // keeps "tài khoản" on one line
    copied: 'Đã chép',
  },
  en: {
    title: 'Donate',
    line: 'The game is free. If you enjoy it, you can chip in for the server.',
    alt: `${DONATE_BANK} transfer QR code, account number ${DONATE_ACCOUNT}`,
    hold: 'Or press and hold the code to save it.',
    save: 'Save picture',
    copy: 'Copy account number',
    copied: 'Copied',
  },
};

/** In-app browsers ignore `download`: there the picture is opened instead, to be saved by holding it. */
const cannotDownload = () => /Zalo|FBAN|FBAV|Instagram|Line\//i.test(navigator.userAgent) || !('download' in HTMLAnchorElement.prototype);

export function DonateSheet({ lang, onClose }: { lang: Language; onClose: () => void }) {
  const t = TEXT[lang];
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard?.writeText(DONATE_ACCOUNT).then(() => setCopied(true), () => {});
  // No clipboard (an old in-app browser): the number on screen selects whole with one tap.
  return (
    <Sheet title={t.title} closeLabel={MENU_TEXT[lang].close} onClose={onClose} data-testid="donate-sheet">
      <p className="text-body text-center mb-1 [@media(max-height:500px)]:hidden">{t.line}</p>
      {/* Short screens put the code beside the number and buttons, so nothing needs a scroll. */}
      <div className="flex flex-col items-center gap-2 text-center [@media(max-height:500px)]:flex-row">
        {/* The owner's own picture, on white, nothing drawn over it. */}
        <img
          src={qrUrl}
          alt={t.alt}
          width={295}
          height={343}
          data-testid="donate-qr"
          className="h-auto w-auto max-w-full max-h-[max(12rem,100dvh-23rem)] sm:max-h-none [@media(max-height:500px)]:!max-h-[calc(100dvh-5rem)] [@media(max-height:500px)]:!max-w-[46%] bg-white rounded-cut [-webkit-touch-callout:default]"
        />
        <div className="w-full min-w-0 space-y-2">
          <p className="text-name tabular-nums leading-tight [@media(max-height:500px)]:text-body">
            <span className="text-caption text-fg-muted [@media(max-height:500px)]:block">{DONATE_BANK} </span>
            <b className="inline-block select-all tracking-wide" data-testid="donate-account">{DONATE_ACCOUNT}</b>
          </p>
          <div className="flex gap-2 [@media(max-height:500px)]:flex-col">
            <a
              href={qrUrl}
              {...(cannotDownload() ? { target: '_blank', rel: 'noopener' } : { download: 'ung-ho-ma-soi.png' })}
              data-testid="donate-save"
              className="ui-plaque relative inline-flex flex-1 items-center justify-center gap-2 min-h-[48px] px-3 [@media(max-height:500px)]:px-1 [@media(max-height:500px)]:whitespace-nowrap text-body font-bold"
            >
              <Download className="w-5 h-5 shrink-0" aria-hidden />
              {t.save}
            </a>
            <Button data-testid="donate-copy" onClick={copy} className="flex-1 !px-2 [@media(max-height:500px)]:!px-3 min-h-[48px]">
              {copied ? <Check className="w-5 h-5 shrink-0" aria-hidden /> : <Copy className="w-5 h-5 shrink-0" aria-hidden />}
              <span aria-live="polite">{copied ? t.copied : t.copy}</span>
            </Button>
          </div>
          <p className="text-caption text-fg-muted [@media(pointer:fine)]:hidden [@media(max-height:500px)]:hidden">{t.hold}</p>
        </div>
      </div>
    </Sheet>
  );
}
