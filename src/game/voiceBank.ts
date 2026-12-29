// The narrator's names and name data, in their own chunk: loaded when a table is set, not on first visit.
import type { VoiceBank } from './callNames';
import { NAME_SYLLABLES, TONELESS_NAMES } from './nameData';
import { VOICE_NAMES } from './voiceNames';

export const VOICE_BANK: VoiceBank = { names: VOICE_NAMES, syllables: NAME_SYLLABLES, toneless: TONELESS_NAMES };
