// Prints every line the narrator has to have on file, for record.py: npx tsx scripts/voice/clips.ts
import { NAME_LINES, MAX_SEATS, fixedNarration, seatCall } from '../../src/game/narration';
import { ROLE_CALLOUT_LINES } from '../../src/utils/sound';
import { ROLES } from '../../src/game/roles';
import type { RoleId } from '../../src/types/game';

console.log(
  JSON.stringify({
    fixed: [...new Set([...fixedNarration(Object.keys(ROLES) as RoleId[]), ...Object.values(ROLE_CALLOUT_LINES).map((r) => r.quotes.vi)])],
    templates: Object.values(NAME_LINES).map((line) => line('{}')),
    seats: Array.from({ length: MAX_SEATS }, (_, i) => seatCall(i + 1)),
  }),
);
