import { useEffect, useRef } from 'react';
import { replaceUrl } from './useBack';
import type { Language } from '../types/game';
import { MENU_TEXT } from '../utils/i18nMenu';
import { answerForRoom, openElsewhere, takeJoinLink } from '../utils/joinLink';

interface Options {
  lang: Language;
  /** The Online room this tab is in now, waiting or playing. */
  roomHere: () => string | null;
  /** The room this tab sat in before the link replaced the page; it is being taken back. */
  restoring: string | null;
  /** The road a friend's invite takes. */
  join: (code: string) => void;
  say: (text: string | null, action?: { label: string; run: () => void }, ask?: SeatedAsk) => void;
}

/** The question's gentler wording, right only while the held room is known to have no match to lose. */
export interface SeatedAsk {
  held: string;
  lobbyText: string;
}

/** Opens `?join=` links. Never gives up a chair on its own: somebody already seated is asked. */
export function useJoinLink(options: Options) {
  const ref = useRef(options);
  ref.current = options;
  /** A link waiting behind the chair this tab already holds. */
  const waiting = useRef<string | null>(null);
  const taken = useRef(false);

  useEffect(() => answerForRoom(() => ref.current.roomHere()), []);
  useEffect(() => {
    const code = takeJoinLink(replaceUrl);
    const held = ref.current.restoring;
    if (!code || code === held) return; // our own room: the restore already takes us there
    if (held) waiting.current = code; // before any wait: the restore may answer first
    void openElsewhere(code).then((elsewhere) => {
      const { lang, join, say } = ref.current;
      if (held && taken.current) return; // the old room was already gone and the link has been opened
      if (elsewhere) {
        waiting.current = null;
        return say(MENU_TEXT[lang].linkOtherTab(code));
      }
      if (!held) return join(code);
      const action = {
        label: MENU_TEXT[lang].linkGo,
        run: () => {
          waiting.current = null;
          ref.current.say(null);
          ref.current.join(code);
        },
      };
      say(MENU_TEXT[lang].linkQuitMatch(code), action, { held, lobbyText: MENU_TEXT[lang].linkWhileSeated(code, held) });
    });
  }, []);

  return {
    /** The old room is back: nothing more happens unless the player asks. */
    seated: () => void (waiting.current = null),
    /** The old room is gone: true when a link was waiting and is now being opened. */
    takeOver: (): boolean => {
      const code = waiting.current;
      waiting.current = null;
      if (!code) return false;
      taken.current = true;
      ref.current.say(null);
      ref.current.join(code);
      return true;
    },
  };
}
