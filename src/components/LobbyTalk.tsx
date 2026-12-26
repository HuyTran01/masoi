// Chat and mic in the lobby after a match: people already back and people still on the result screen keep talking.
import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Mic, MicOff, Send, X } from 'lucide-react';
import { followsTalk, isTalk } from '../game/chatChannels';
import { MENU_TEXT } from '../utils/i18nMenu';
import type { RealtimeChatMessage } from '../server/realtimeRooms';
import type { Language } from '../types/game';
import { IconButton } from './ui/Button';
import { Sheet } from './ui/Sheet';

export function LobbyTalk({ lang, messages, unsent = [], meId, micOn, onToggleMic, onSend, onRetry, onDrop }: {
  lang: Language;
  messages: RealtimeChatMessage[];
  /** Own lines the server refused or never got. */
  unsent?: RealtimeChatMessage[];
  onRetry?: (message: RealtimeChatMessage) => void;
  onDrop?: (message: RealtimeChatMessage) => void;
  meId: string;
  micOn: boolean;
  onToggleMic: () => void;
  onSend: (text: string) => void;
}) {
  const m = MENU_TEXT[lang];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  // The village's own lines only: the ghost and pack channels belong to the result screen.
  const lines = messages.filter((x) => isTalk(x) && !x.isGhost && !x.isWolf);
  const others = lines.filter((x) => x.senderId !== meId).map((x) => x.id);
  const [seen, setSeen] = useState(() => others.at(-1));
  const unread = !open && others.length > 0 && others.at(-1) !== seen;
  // The sheet scrolls from the top: bring the newest line, and any unsent one, into view, but not somebody reading up.
  const listRef = useRef<HTMLOListElement>(null);
  const newest = lines.at(-1)?.id;
  const mine = lines.at(-1)?.senderId === meId;
  const was = useRef({ open: false, newest, unsent: unsent.length });
  useEffect(() => {
    const before = was.current;
    was.current = { open, newest, unsent: unsent.length };
    const list = listRef.current;
    const box = list?.closest('.sheet-body');
    if (!list || !box) return;
    // how far from the end it was before this line came in (the newest sits after the unsent ones in the DOM)
    const added = newest === before.newest ? 0 : (list.children[unsent.length] as HTMLElement | undefined)?.offsetHeight ?? 0;
    // braces around the call: newer browsers return a promise from scrollIntoView, which React would take for a cleanup
    if (followsTalk({ newest, mine, unsent: unsent.length }, before, box.scrollHeight - box.scrollTop - box.clientHeight - added)) {
      list.scrollIntoView({ block: 'end' });
    }
  }, [open, newest, unsent.length]);
  const toggle = (next: boolean) => {
    setSeen(others.at(-1));
    setOpen(next);
  };
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft('');
  };

  return (
    <div className="flex shrink-0 gap-1.5">
      <IconButton label={unread ? m.chatNew : m.chat} data-testid="lobby-chat-btn" aria-haspopup="dialog" onClick={() => toggle(true)} className="relative">
        <MessageSquare className="w-6 h-6" strokeWidth={2.5} aria-hidden />
        {unread && <span aria-hidden className="absolute top-1 right-1 h-3 w-3 rounded-full border-2 border-bg bg-son" />}
      </IconButton>
      <IconButton label={micOn ? m.micOff : m.micOn} data-testid="lobby-mic-btn" aria-pressed={micOn} onClick={onToggleMic}>
        {micOn ? <Mic className="w-6 h-6" strokeWidth={2.5} aria-hidden /> : <MicOff className="w-6 h-6" strokeWidth={2.5} aria-hidden />}
      </IconButton>
      {open && (
        <Sheet
          title={m.chat}
          closeLabel={m.close}
          onClose={() => toggle(false)}
          data-testid="lobby-chat-sheet"
          footer={
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={400} aria-label={m.chat} data-testid="lobby-chat-input" className="min-h-11 min-w-0 flex-1 rounded-cut border-2 border-edge bg-bg px-3 text-base" />
              {/* The focus stays in the field, so the phone keyboard stays up. */}
              <IconButton label={m.send} data-testid="lobby-chat-send-btn" onMouseDown={(e) => e.preventDefault()} onClick={send}>
                <Send className="w-5 h-5" strokeWidth={2.5} aria-hidden />
              </IconButton>
            </form>
          }
        >
          {/* Reversed column: newest first in the DOM, at the bottom on screen. */}
          <ol ref={listRef} aria-live="polite" className="flex flex-col-reverse gap-1.5 scroll-mb-4">
            {[...unsent].reverse().map((x) => (
              <li key={x.id} className="break-words text-body">
                <b>{m.you}</b> {x.text}
                <span className="flex items-center justify-between gap-2">
                  <button type="button" data-testid="chat-retry-btn" onClick={() => onRetry?.(x)} className="min-h-11 text-caption font-bold text-danger underline cursor-pointer">
                    {lang === 'vi' ? 'Chưa gửi. Bấm để gửi lại' : 'Not sent. Tap to send again'}
                  </button>
                  <IconButton label={lang === 'vi' ? 'Bỏ tin này' : 'Drop this line'} data-testid="chat-drop-btn" onClick={() => onDrop?.(x)}>
                    <X className="w-5 h-5" aria-hidden />
                  </IconButton>
                </span>
              </li>
            ))}
            {[...lines].reverse().map((x) => (
              <li key={x.id} className="break-words text-body">
                {x.isNotice ? null : <><b>{x.senderId === meId ? m.you : x.senderName}</b> </>}{x.text}
              </li>
            ))}
          </ol>
        </Sheet>
      )}
    </div>
  );
}
