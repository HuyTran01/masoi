import { Language, Phase, Player, RoleId, VoteRecord } from '../types/game';

export type AgrouMapBiome =
  | 'san_dinh'
  | 'forest'
  | 'frostpeak'
  | 'autumn'
  | 'cau_vang'
  | 'ha_long'
  | 'son_doong'
  | 'hoi_an';

export const ALL_MAP_BIOMES: readonly AgrouMapBiome[] = [
  'san_dinh',
  'forest',
  'frostpeak',
  'autumn',
  'cau_vang',
  'ha_long',
  'son_doong',
  'hoi_an',
] as const;

export function isValidMapBiome(value: unknown): value is AgrouMapBiome {
  return typeof value === 'string' && (ALL_MAP_BIOMES as readonly string[]).includes(value);
}

export type AgrouHatId =
  | 'none'
  | 'witch'
  | 'crown'
  | 'knight'
  | 'straw'
  | 'antlers'
  | 'pirate';

export type AgrouEmoteId =
  | 'wave'
  | 'accuse'
  | 'clap'
  | 'laugh'
  | 'panic'
  | 'dance';

export interface AgrouAvatarConfig {
  hat: AgrouHatId;
  cloakColor: number;
  titleId: string;
  mapBiome: AgrouMapBiome;
}

export interface AgrouEmoteEvent {
  id: string;
  playerId: string;
  emote: AgrouEmoteId;
  timestamp: number;
}

export const CAMPFIRE_ABSTAIN_ID = '__CAMPFIRE_ABSTAIN__';

/** Online: how long the dusk poster has, counted by the server before the first night role's time and by the client before it closes. */
export const ANNOUNCEMENT_GRACE_MS = 8000;

/** The longest a verdict waits for the narrator: the hanged called by seat reads for about 10 s. */
const VERDICT_MAX_MS = 12_000;

/** Folds a verdict nothing holds: after the grace time, later while it is still being read out. Returns the cancel. */
export function foldVerdict(speaking: () => boolean, fold: () => void): () => void {
  let waited = ANNOUNCEMENT_GRACE_MS;
  const check = () => {
    if (!speaking() || waited >= VERDICT_MAX_MS) return fold();
    waited += 250;
    id = setTimeout(check, 250);
  };
  let id = setTimeout(check, ANNOUNCEMENT_GRACE_MS);
  return () => clearTimeout(id);
}

/** Reading time the day is given for the dawn poster (and, with a death, the film before it). */
export const dawnGraceMs = (deaths: number) => ANNOUNCEMENT_GRACE_MS + (deaths > 0 ? 5000 : 0);

export interface AgrouBiomePalette {
  id: AgrouMapBiome;
  icon: string;
  name: Record<Language, string>;
  subtitle: Record<Language, string>;
  daySky: number;
  nightSky: number;
  blindNightSky: number;
  dayHemiSky: number;
  dayHemiGround: number;
  nightHemiSky: number;
  nightHemiGround: number;
  daySunColor: number;
  nightMoonLight: number;
  groundDay: number;
  groundNight: number;
  clearingDirt: number;
  foliagePrimary: number;
  foliageSecondary: number;
  foliageAccent: number;
  rockColor: number;
  mountainColor: number;
  mountainSnowCap: number;
  roofColor: number;
  wallColor: number;
  ambientParticleColor: number;
}

export const AGROU_BIOMES: Record<AgrouMapBiome, AgrouBiomePalette> = {
  san_dinh: {
    id: 'san_dinh',
    icon: '🏯',
    name: { vi: 'Sân Đình', en: 'Village Courtyard' },
    subtitle: {
      vi: 'Mái đình cong, cây đa, ao sen và lũy tre quanh bếp lửa giữa sân gạch',
      en: 'Curved temple roof, banyan, lotus pond and bamboo hedge around a brick courtyard fire',
    },
    daySky: 0xf6ebcf,
    nightSky: 0x2c3a66,
    blindNightSky: 0x04060c,
    dayHemiSky: 0xdcebfa,
    dayHemiGround: 0xa58a62,
    nightHemiSky: 0x5b74b0,
    nightHemiGround: 0x1e2233,
    daySunColor: 0xfff3d6,
    nightMoonLight: 0xa9bfe8,
    groundDay: 0xa98a5e,
    groundNight: 0x3e3830,
    clearingDirt: 0xa98a5e,
    foliagePrimary: 0x4f7a34,
    foliageSecondary: 0x6e8f3c,
    foliageAccent: 0xe58aa0,
    rockColor: 0x8e8d84,
    mountainColor: 0x3f5a4a,
    mountainSnowCap: 0x6e8f6c,
    roofColor: 0x8e4a2e,
    wallColor: 0xc9b08a,
    ambientParticleColor: 0xffd27a,
  },
  forest: {
    id: 'forest',
    icon: '🌲',
    name: {
      vi: 'Trại Rừng Cổ Thụ',
      en: 'Redwood Camp',
    },
    subtitle: {
      vi: 'Nhà gỗ kiểm lâm, totem cú rừng & không khí ấm áp quanh lửa trại cổ thụ',
      en: 'Timber ranger cabin, carved owl totem, string lanterns & cauldron campfire',
    },
    daySky: 0xaab8a2,
    nightSky: 0x0e1828,
    blindNightSky: 0x050810,
    dayHemiSky: 0xffe8c2,
    dayHemiGround: 0x3b4d24,
    nightHemiSky: 0x5274a6,
    nightHemiGround: 0x162119,
    daySunColor: 0xffdea3,
    nightMoonLight: 0x99c4f8,
    groundDay: 0x456b26,
    groundNight: 0x20381e,
    clearingDirt: 0x7d5837,
    foliagePrimary: 0x2a4f25,
    foliageSecondary: 0x3e6f2c,
    foliageAccent: 0x679935,
    rockColor: 0x6f7574,
    mountainColor: 0x384d3b,
    mountainSnowCap: 0xd2dfd6,
    roofColor: 0xe6dcc8,
    wallColor: 0x454a4d,
    ambientParticleColor: 0xffd56b,
  },
  frostpeak: {
    id: 'frostpeak',
    icon: '🏔️',
    name: {
      vi: 'Đỉnh Tuyết Trắng',
      en: 'Frostpeak Citadel',
    },
    subtitle: {
      vi: 'Nhà dài Bắc Âu, lều tuyết Igloo, cột băng cổ ngữ, hồ băng & cực quang',
      en: 'Nordic longhouse, glowing igloos, runic ice monoliths, glacial tarn & aurora',
    },
    daySky: 0x9ebcd2,
    nightSky: 0x111f36,
    blindNightSky: 0x060b16,
    dayHemiSky: 0xc5dbee,
    dayHemiGround: 0x5d778f,
    nightHemiSky: 0x6e9ad0,
    nightHemiGround: 0x23354c,
    daySunColor: 0xf7e6cb,
    nightMoonLight: 0xb4dcfa,
    groundDay: 0xb8cbd9,
    groundNight: 0x546b85,
    clearingDirt: 0x8a7967,
    foliagePrimary: 0x2a504b,
    foliageSecondary: 0xb4cadb,
    foliageAccent: 0x456f68,
    rockColor: 0x6c7a88,
    mountainColor: 0x4b6176,
    mountainSnowCap: 0xcfdde8,
    roofColor: 0xc4d0da,
    wallColor: 0x46596c,
    ambientParticleColor: 0xdcebf7,
  },
  autumn: {
    id: 'autumn',
    icon: '🌿',
    name: {
      vi: 'Thảo Nguyên',
      en: 'Riverside Meadow',
    },
    subtitle: {
      vi: 'Đồi cỏ xanh mướt, suối trong, đại thụ cổ & đom đóm bay lấp lánh',
      en: 'Rolling emerald hills, sparkling river, ancient oaks & golden fireflies',
    },
    daySky: 0xd8d2ae,
    nightSky: 0x111f38,
    blindNightSky: 0x060b16,
    dayHemiSky: 0xffecc4,
    dayHemiGround: 0x4a6624,
    nightHemiSky: 0x5b82b8,
    nightHemiGround: 0x1a2c1c,
    daySunColor: 0xffe29e,
    nightMoonLight: 0xa2caf8,
    groundDay: 0x4b7424,
    groundNight: 0x234222,
    clearingDirt: 0x865d38,
    foliagePrimary: 0x365c20,
    foliageSecondary: 0x56822b,
    foliageAccent: 0x7ba63a,
    rockColor: 0x7d8078,
    mountainColor: 0x4e7030,
    mountainSnowCap: 0x7da145,
    roofColor: 0xdfd2b4,
    wallColor: 0x624e3b,
    ambientParticleColor: 0xffe885,
  },
  cau_vang: {
    id: 'cau_vang',
    icon: '🌉',
    name: {
      vi: 'Cầu Vàng Bà Nà',
      en: 'Golden Bridge',
    },
    subtitle: {
      vi: 'Đôi bàn tay đá khổng lồ nâng cầu vàng uốn lượn giữa rừng núi & biển mây Đà Nẵng',
      en: 'Monumental stone hands cradling the curved Golden Bridge above Ba Na Hills clouds',
    },
    daySky: 0xb5d6e6,
    nightSky: 0x101d32,
    blindNightSky: 0x050912,
    dayHemiSky: 0xe2f2ff,
    dayHemiGround: 0x446338,
    nightHemiSky: 0x6488b8,
    nightHemiGround: 0x1a2a24,
    daySunColor: 0xfff0c8,
    nightMoonLight: 0xb5d5f8,
    groundDay: 0x467330,
    groundNight: 0x1f3a20,
    clearingDirt: 0x9b9282,
    foliagePrimary: 0x24562a,
    foliageSecondary: 0x3d7c38,
    foliageAccent: 0x6ba644,
    rockColor: 0x7d807c,
    mountainColor: 0x3a644b,
    mountainSnowCap: 0xd9e8f0,
    roofColor: 0xd9a432,
    wallColor: 0x8d8980,
    ambientParticleColor: 0xf4f8fc,
  },
  ha_long: {
    id: 'ha_long',
    icon: '⛵',
    name: {
      vi: 'Vịnh Hạ Long',
      en: 'Ha Long Bay',
    },
    subtitle: {
      vi: 'Đảo đá vôi sừng sững trên mặt biển ngọc bích, làng chài nổi, cầu gỗ & thuyền buồm',
      en: 'Limestone karst islands on emerald water, floating fishing village, piers & junk boats',
    },
    daySky: 0xaed9df,
    nightSky: 0x0c1b2c,
    blindNightSky: 0x040912,
    dayHemiSky: 0xdcf4f5,
    dayHemiGround: 0x2a6962,
    nightHemiSky: 0x5288a8,
    nightHemiGround: 0x112b2f,
    daySunColor: 0xffecc0,
    nightMoonLight: 0x9fd8f0,
    groundDay: 0x4d7936,
    groundNight: 0x1e3824,
    clearingDirt: 0xc2b08d,
    foliagePrimary: 0x20572c,
    foliageSecondary: 0x387838,
    foliageAccent: 0x5d9c44,
    rockColor: 0x898c86,
    mountainColor: 0x46635a,
    mountainSnowCap: 0x7fa37d,
    roofColor: 0xa95335,
    wallColor: 0x7a654a,
    ambientParticleColor: 0xd9f7f2,
  },
  son_doong: {
    id: 'son_doong',
    icon: '🕳️',
    name: {
      vi: 'Hang Sơn Đoòng',
      en: 'Son Doong Cave',
    },
    subtitle: {
      vi: 'Vòm hang đá vôi khổng lồ, giếng trời rọi nắng, rừng nguyên sinh & sông ngầm xanh ngọc',
      en: 'Colossal limestone cavern, sunlit doline skylight, underground jungle & turquoise river',
    },
    daySky: 0x3b4844,
    nightSky: 0x121820,
    blindNightSky: 0x04060a,
    dayHemiSky: 0xa6ccb8,
    dayHemiGround: 0x4b4032,
    nightHemiSky: 0x446672,
    nightHemiGround: 0x1d1a16,
    daySunColor: 0xfff2c6,
    nightMoonLight: 0x7fc4d6,
    groundDay: 0x5a5042,
    groundNight: 0x2b2722,
    clearingDirt: 0x7c6a54,
    foliagePrimary: 0x245c2c,
    foliageSecondary: 0x3e8238,
    foliageAccent: 0x6ab346,
    rockColor: 0x62574b,
    mountainColor: 0x453d36,
    mountainSnowCap: 0x6b6054,
    roofColor: 0x52483f,
    wallColor: 0x4a4038,
    ambientParticleColor: 0xd9f5d0,
  },
  hoi_an: {
    id: 'hoi_an',
    icon: '🏮',
    name: {
      vi: 'Phố Cổ Hội An',
      en: 'Hoi An Ancient Town',
    },
    subtitle: {
      vi: 'Nhà cổ tường vàng ngói đỏ, Chùa Cầu bắc qua sông Hoài, đèn lồng lụa & thuyền hoa đăng',
      en: 'Ochre shophouses, Japanese Covered Bridge, silk lanterns & glowing river canal',
    },
    daySky: 0xe3b888,
    nightSky: 0x14192e,
    blindNightSky: 0x060812,
    dayHemiSky: 0xffd7a3,
    dayHemiGround: 0x5d442b,
    nightHemiSky: 0x5a689c,
    nightHemiGround: 0x2b1f1a,
    daySunColor: 0xffcc7a,
    nightMoonLight: 0x9bb8e8,
    groundDay: 0x8b7b66,
    groundNight: 0x3c342e,
    clearingDirt: 0x9c8b73,
    foliagePrimary: 0x2c612d,
    foliageSecondary: 0x477d38,
    foliageAccent: 0xc93b7b,
    rockColor: 0x7f7668,
    mountainColor: 0x6e553d,
    mountainSnowCap: 0xb65d38,
    roofColor: 0xb55336,
    wallColor: 0xe0b24c,
    ambientParticleColor: 0xffcb66,
  },
};

export interface AgrouHatOption {
  id: AgrouHatId;
  icon: string;
  label: Record<Language, string>;
}

export const AGROU_HATS: AgrouHatOption[] = [
  {
    id: 'none',
    icon: '🧑',
    label: { vi: 'Tóc Gọn', en: 'Bare Head',},
  },
  {
    id: 'witch',
    icon: '🧙',
    label: { vi: 'Mũ Thầy Mo', en: 'Shaman Hat',},
  },
  {
    id: 'knight',
    icon: '⛑️',
    label: { vi: 'Nón Dấu Lính Lệ', en: 'Guard Cap',},
  },
  {
    id: 'straw',
    icon: '👒',
    label: { vi: 'Nón Lá', en: 'Palm-Leaf Hat',},
  },
  {
    id: 'antlers',
    icon: '🐃',
    label: { vi: 'Mũ Hội Chọi Trâu', en: 'Buffalo Festival Horns',},
  },
  {
    id: 'pirate',
    icon: '⚓',
    label: { vi: 'Mũ Thủy Quân', en: 'River Navy Cap',},
  },
  {
    id: 'crown',
    icon: '👑',
    label: { vi: 'Mũ Trạng Nguyên', en: 'Laureate Cap',},
  },
];

export interface AgrouCloakOption {
  id: string;
  hex: number;
  cssHex: string;
  label: Record<Language, string>;
}

export const AGROU_CLOAK_COLORS: AgrouCloakOption[] = [
  { id: 'crimson', hex: 0xc83737, cssHex: '#c83737', label: { vi: 'Đỏ Rượu Vang', en: 'Tavern Crimson',} },
  { id: 'forest', hex: 0x2f7d4d, cssHex: '#2f7d4d', label: { vi: 'Xanh Rừng Già', en: 'Forest Ranger',} },
  { id: 'cobalt', hex: 0x2d68a8, cssHex: '#2d68a8', label: { vi: 'Lam Hiệp Sĩ', en: 'Royal Cobalt',} },
  { id: 'ochre', hex: 0xd48324, cssHex: '#d48324', label: { vi: 'Vàng Lửa Trại', en: 'Ember Ochre',} },
  { id: 'plum', hex: 0x7b3fa0, cssHex: '#7b3fa0', label: { vi: 'Tím Huyền Bí', en: 'Mystic Plum',} },
  { id: 'teal', hex: 0x1d8a8a, cssHex: '#1d8a8a', label: { vi: 'Ngọc Bích', en: 'Deep Teal',} },
  { id: 'berry', hex: 0xb83b70, cssHex: '#b83b70', label: { vi: 'Hồng Lựu', en: 'Berry Cloak',} },
  { id: 'charcoal', hex: 0x454f5e, cssHex: '#454f5e', label: { vi: 'Xám Thợ Săn', en: 'Hunter Slate',} },
];

export interface AgrouTitleOption {
  id: string;
  label: Record<Language, string>;
}

export const AGROU_TITLES: AgrouTitleOption[] = [
  { id: 'campfire_sleuth', label: { vi: 'Thám Tử Lửa Trại', en: 'Campfire Sleuth',} },
  { id: 'wolf_bane', label: { vi: 'Khắc Tinh Bầy Sói', en: 'Wolf Bane',} },
  { id: 'silver_tongue', label: { vi: 'Bậc Thầy Thuyết Phục', en: 'Silver Tongue',} },
  { id: 'midnight_shadow', label: { vi: 'Bóng Ma Nửa Đêm', en: 'Midnight Shadow',} },
  { id: 'village_keeper', label: { vi: 'Người Giữ Lửa Làng', en: 'Village Keeper',} },
  { id: 'mayor_charm', label: { vi: 'Thị Trưởng Tài Ba', en: 'Grand Mayor',} },
];

export interface AgrouEmoteOption {
  id: AgrouEmoteId;
  icon: string;
  label: Record<Language, string>;
  bubble: Record<Language, string>;
}

export const AGROU_EMOTES: AgrouEmoteOption[] = [
  {
    id: 'wave',
    icon: '👋',
    label: { vi: 'Vẫy Chào', en: 'Wave',},
    bubble: { vi: '👋 Xin chào cả làng!', en: '👋 Hello village!',},
  },
  {
    id: 'accuse',
    icon: '👉',
    label: { vi: 'Chỉ Mặt', en: 'Point',},
    bubble: { vi: '👉 Rất đáng nghi!', en: '👉 Looking sus!',},
  },
  {
    id: 'clap',
    icon: '👏',
    label: { vi: 'Vỗ Tay', en: 'Clap',},
    bubble: { vi: '👏 Suy luận hay lắm!', en: '👏 Great deduction!',},
  },
  {
    id: 'laugh',
    icon: '😂',
    label: { vi: 'Cười Lớn', en: 'Laugh',},
    bubble: { vi: '😂 Hahaha không phải tôi!', en: '😂 Haha not me!',},
  },
  {
    id: 'panic',
    icon: '😱',
    label: { vi: 'Hoảng Hốt', en: 'Panic',},
    bubble: { vi: '😱 Khoan đã nghe tôi nói!', en: '😱 Wait hear me out!',},
  },
  {
    id: 'dance',
    icon: '💃',
    label: { vi: 'Nhảy Múa', en: 'Dance',},
    bubble: { vi: '💃 Quẩy quanh lửa trại!', en: '💃 Campfire groove!',},
  },
];

export const DEFAULT_AGROU_AVATAR: AgrouAvatarConfig = {
  hat: 'witch',
  cloakColor: AGROU_CLOAK_COLORS[0].hex,
  titleId: 'campfire_sleuth',
  mapBiome: 'san_dinh',
};

const STORAGE_KEY = 'werewolf_agrou_avatar_v1';
const AVATAR_SCHEMA_VERSION = 3; // 3: Sân Đình became the default map

export function migrateAgrouAvatarPayload(rawParsed: unknown): AgrouAvatarConfig {
  if (!rawParsed || typeof rawParsed !== 'object') {
    return { ...DEFAULT_AGROU_AVATAR };
  }
  const parsed = rawParsed as Record<string, unknown>;
  const validHat = AGROU_HATS.some((h) => h.id === parsed.hat)
    ? (parsed.hat as AgrouHatId)
    : DEFAULT_AGROU_AVATAR.hat;

  let normalizedColor: number | null = null;
  if (typeof parsed.cloakColor === 'number' && Number.isFinite(parsed.cloakColor)) {
    normalizedColor = parsed.cloakColor;
  } else if (typeof parsed.cloakColor === 'string') {
    const cleanHex = parsed.cloakColor.replace(/^#/, '');
    const asInt = parseInt(cleanHex, 16);
    if (!Number.isNaN(asInt)) normalizedColor = asInt;
  }
  const validColor =
    normalizedColor !== null && AGROU_CLOAK_COLORS.some((c) => c.hex === normalizedColor)
      ? normalizedColor
      : DEFAULT_AGROU_AVATAR.cloakColor;

  const validTitle = AGROU_TITLES.some((t) => t.id === parsed.titleId)
    ? String(parsed.titleId)
    : DEFAULT_AGROU_AVATAR.titleId;

  const legacyBiomeMap: Record<string, AgrouMapBiome> = {
    san_dinh: 'san_dinh',
    forest: 'forest',
    redwood: 'forest',
    frostpeak: 'frostpeak',
    snow: 'frostpeak',
    winter: 'frostpeak',
    autumn: 'autumn',
    meadow: 'autumn',
    river: 'autumn',
    cau_vang: 'cau_vang',
    golden_bridge: 'cau_vang',
    bana: 'cau_vang',
    ha_long: 'ha_long',
    halong: 'ha_long',
    son_doong: 'son_doong',
    sondoong: 'son_doong',
    hoi_an: 'hoi_an',
    hoian: 'hoi_an',
  };
  const biomeKey = typeof parsed.mapBiome === 'string' ? parsed.mapBiome.toLowerCase() : '';
  const validBiome: AgrouMapBiome = legacyBiomeMap[biomeKey] || DEFAULT_AGROU_AVATAR.mapBiome;

  return {
    hat: validHat,
    cloakColor: validColor,
    titleId: validTitle,
    mapBiome: validBiome,
  };
}

export function loadAgrouAvatarConfig(): AgrouAvatarConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_AGROU_AVATAR };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AGROU_AVATAR };
    const parsed = JSON.parse(raw);
    const migrated = migrateAgrouAvatarPayload(parsed);
    if (!parsed || typeof parsed !== 'object' || parsed._v !== AVATAR_SCHEMA_VERSION) {
      // Before 3 the default was 'forest', saved with any wardrobe change: once, move those to the new default.
      if (migrated.mapBiome === 'forest' && !(parsed?._v >= 3)) migrated.mapBiome = DEFAULT_AGROU_AVATAR.mapBiome;
      saveAgrouAvatarConfig(migrated);
    }
    return migrated;
  } catch {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    return { ...DEFAULT_AGROU_AVATAR };
  }
}

export function saveAgrouAvatarConfig(cfg: AgrouAvatarConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const safeCfg = migrateAgrouAvatarPayload(cfg);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...safeCfg, _v: AVATAR_SCHEMA_VERSION })
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Assigns varied low-poly medieval hats & warm cloak colors to bot players so every campfire circle looks lively like Agrou.
 */
export function getBotCosmetics(seatIndex: number): { hat: AgrouHatId; cloakColor: number } {
  const botHatPool: AgrouHatId[] = ['straw', 'knight', 'witch', 'antlers', 'pirate', 'none'];
  return {
    hat: botHatPool[seatIndex % botHatPool.length],
    cloakColor: AGROU_CLOAK_COLORS[(seatIndex + 1) % AGROU_CLOAK_COLORS.length].hex,
  };
}

// ============================================================================
// AGROU MAYOR (THỊ TRƯỞNG) & CAMPFIRE ABSTENTION VOTING ENGINE
// ============================================================================

export function electMayorForVillage(
  players: Player[],
  preferredCandidateId?: string | null,
  rng: () => number = Math.random
): string | null {
  const alive = players.filter((p) => p.isAlive);
  if (alive.length === 0) return null;
  if (preferredCandidateId && alive.some((p) => p.id === preferredCandidateId)) {
    return preferredCandidateId;
  }
  return alive[Math.floor(rng() * alive.length)].id;
}

export function resolveNextMayorIfNeeded(
  players: Player[],
  currentMayorId: string | null,
  rng: () => number = Math.random,
  isConnected?: (id: string) => boolean
): { nextMayorId: string | null; transferredFromName?: string; transferredToName?: string } {
  const alive = players.filter((p) => p.isAlive);
  if (alive.length === 0) return { nextMayorId: null };

  if (currentMayorId && alive.some((p) => p.id === currentMayorId)) {
    return { nextMayorId: currentMayorId };
  }

  const deadMayor = currentMayorId ? players.find((p) => p.id === currentMayorId) : null;
  // Random successor, humans first so a bot never inherits while a real player is still alive.
  const humans = alive.filter((p) => !p.isBot);
  const online = isConnected ? humans.filter((p) => isConnected(p.id)) : [];
  const pool = online.length > 0 ? online : humans.length > 0 ? humans : alive;
  const successor = pool[Math.floor(rng() * pool.length)];
  return {
    nextMayorId: successor.id,
    transferredFromName: deadMayor?.name,
    transferredToName: successor.name,
  };
}

export interface MayorWeightedVoteResult {
  targetId: string | null;
  isTie: boolean;
  counts: Record<string, number>;
  abstainCount: number;
  abstainerIds: string[];
  mayorVoteTargetId: string | null;
}

/** Whose ballot counts twice: the Mayor's, unless it is a blank the game cast for him. */
export function doubleVoterId(votes: VoteRecord[], mayorId: string | null | undefined): string | null {
  return mayorId && !votes.some((v) => v.voterId === mayorId && v.auto) ? mayorId : null;
}

/**
 * Agrou-style Day Voting Tally:
 * - Each voter's latest vote counts (deduplicated).
 * - Votes cast into the Central Campfire (CAMPFIRE_ABSTAIN_ID) are tracked as explicit Abstentions and NEVER execute anyone.
 * - The living Mayor's vote carries weight 2 (breaking 1-vote ties automatically, just like Agrou!), when he casts it.
 */
export function tallyVotesWithMayor(
  votes: VoteRecord[],
  mayorId: string | null
): MayorWeightedVoteResult {
  const latestVoteByVoter = new Map<string, string>();
  for (const v of votes) {
    if (!v.voterId || !v.targetId) continue;
    latestVoteByVoter.set(v.voterId, v.targetId);
  }

  const counts: Record<string, number> = {};
  const abstainerIds: string[] = [];
  let abstainCount = 0;
  let mayorVoteTargetId: string | null = null;

  const doubled = doubleVoterId(votes, mayorId);
  for (const [voterId, targetId] of latestVoteByVoter.entries()) {
    const weight = voterId === doubled ? 2 : 1;
    if (voterId === mayorId) {
      mayorVoteTargetId = targetId;
    }
    if (targetId === CAMPFIRE_ABSTAIN_ID) {
      abstainCount += weight;
      abstainerIds.push(voterId);
      continue;
    }
    counts[targetId] = (counts[targetId] || 0) + weight;
  }

  let maxVotes = 0;
  let candidates: string[] = [];
  for (const [id, count] of Object.entries(counts)) {
    if (count > maxVotes) {
      maxVotes = count;
      candidates = [id];
    } else if (count === maxVotes) {
      candidates.push(id);
    }
  }

  if (
    maxVotes === 0 ||
    candidates.length === 0 ||
    (abstainCount > 0 && abstainCount >= maxVotes)
  ) {
    return {
      targetId: null,
      isTie: false,
      counts,
      abstainCount,
      abstainerIds,
      mayorVoteTargetId,
    };
  }

  if (candidates.length > 1) {
    return {
      targetId: null,
      isTie: true,
      counts,
      abstainCount,
      abstainerIds,
      mayorVoteTargetId,
    };
  }

  return {
    targetId: candidates[0],
    isTie: false,
    counts,
    abstainCount,
    abstainerIds,
    mayorVoteTargetId,
  };
}

// ============================================================================
// AGROU INTERACTIVE DEDUCTION NOTEBOOK ENGINE
// ============================================================================

export type DeductionTrustLevel = 'unknown' | 'trusted' | 'suspicious' | 'wolf_lock';

export interface PlayerNotebookNote {
  guessedRole: RoleId | 'unknown';
  trust: DeductionTrustLevel;
  memo: string;
}

export interface NotebookTimelineEvent {
  id: string;
  round: number;
  phaseLabel: string;
  text: string;
  tone: 'info' | 'death' | 'clue' | 'mayor';
  /** Shown only in the notebook: who voted for whom, and public warnings of that day. */
  detail?: string;
}

export interface AgrouNotebookState {
  playerNotes: Record<string, PlayerNotebookNote>;
  freeText: string;
  timeline: NotebookTimelineEvent[];
}

export function createInitialNotebook(): AgrouNotebookState {
  return {
    playerNotes: {},
    freeText: '',
    timeline: [],
  };
}

export function updateNotebookPlayerEntry(
  state: AgrouNotebookState,
  playerId: string,
  patch: Partial<PlayerNotebookNote>
): AgrouNotebookState {
  const prev = state.playerNotes[playerId] || {
    guessedRole: 'unknown',
    trust: 'unknown',
    memo: '',
  };
  return {
    ...state,
    playerNotes: {
      ...state.playerNotes,
      [playerId]: { ...prev, ...patch },
    },
  };
}

/**
 * The number a vote row shows: its voters, the doubled ballot (`doubleVoterId`) counting twice. Never add to
 * `entry.votes`, it may already be weighted; it stands only for a row without voters.
 */
function shownVotes(entry: { votes: number; voters?: { id: string }[] }, doubledId: string | null | undefined): number {
  return entry.voters?.length ? entry.voters.length + (entry.voters.some((v) => v.id === doubledId) ? 1 : 0) : entry.votes;
}

/** "An (3: #1 Bình, #3 Chi) | Dũng (1: #2 An)"; the Mayor's extra vote counts in the shown total. Null without voters. */
export function voteSummary(
  entries: { name: string; votes: number; voters?: { id: string; name: string; seatNumber: number }[] }[] | undefined,
  doubledId: string | null | undefined
): string | null {
  if (!entries?.some((e) => e.voters && e.voters.length > 0)) return null;
  return entries
    .map((entry) => {
      const names = (entry.voters || []).map((v) => `#${v.seatNumber} ${v.name}${v.id === doubledId ? ' (👑 x2)' : ''}`).join(', ');
      const shown = shownVotes(entry, doubledId);
      return names ? `${entry.name} (${shown}: ${names})` : `${entry.name} (${shown})`;
    })
    .join(' | ');
}

/**
 * The notebook line for a server announcement. Its own round, not the view's: a day's verdict arrives when
 * the view has already moved on to the next round.
 */
export function announcementTimelineEvent(
  ann: {
    kind: 'dawn' | 'dusk';
    round: number;
    headline: string;
    dayBarSummary?: string;
    victims: unknown[];
    voteBreakdown?: (NonNullable<Parameters<typeof voteSummary>[0]>[number] & { seatNumber: number })[];
    votingMayorId?: string | null;
    publicEvents?: string[];
  },
  lang: Language
) {
  const dusk = ann.kind === 'dusk';
  // One line per target, voters by seat number so it fits a phone: "#3 An (4) ← 2, 5, 7👑".
  const votes = dusk
    ? (ann.voteBreakdown ?? [])
        .filter((e) => e.voters?.length)
        .map((e) => {
          const from = e.voters!.map((v) => `${v.seatNumber}${v.id === ann.votingMayorId ? '👑' : ''}`).join(', ');
          return `${e.seatNumber ? `#${e.seatNumber} ` : ''}${e.name} (${shownVotes(e, ann.votingMayorId)}) ← ${from}`;
        })
    : [];
  const detail = [...votes, ...(dusk ? ann.publicEvents ?? [] : [])].join('\n');
  return {
    ...(detail ? { detail } : {}),
    round: ann.round,
    // Dawn reports the night, dusk the day.
    phaseLabel:
      ann.kind === 'dawn'
        ? lang === 'vi' ? `Đêm ${ann.round}` : `Night ${ann.round}`
        : lang === 'vi' ? `Ngày ${ann.round}` : `Day ${ann.round}`,
    text: ann.dayBarSummary || ann.headline,
    tone: ann.victims.length > 0 ? ('death' as const) : ('info' as const),
  };
}

/**
 * The last round in which the village saw somebody die (0 = nobody yet): Solo's count for the quiet draw, saved and
 * restored with the notebook. ponytail: the timeline keeps 25 entries, far more than three rounds write.
 */
export const lastDeathRound = (timeline: readonly { round: number; tone: string }[]): number =>
  Math.max(0, ...timeline.filter((e) => e.tone === 'death').map((e) => e.round));

export function appendNotebookTimelineEvent(
  state: AgrouNotebookState,
  event: Omit<NotebookTimelineEvent, 'id'>
): AgrouNotebookState {
  // Numbered after the last id, not the list length: the list is capped, so length repeats.
  const seq = Number(state.timeline[state.timeline.length - 1]?.id.split('_')[1] ?? 0) + 1;
  const id = `nb_${seq}_${event.round}_${event.tone}`;
  return {
    ...state,
    timeline: [...state.timeline.slice(-24), { ...event, id }],
  };
}

export function formatNotebookShareSummary(
  state: AgrouNotebookState,
  players: Player[],
  lang: Language
): string {
  const suspects: string[] = [];
  const trusted: string[] = [];

  players.forEach((p, idx) => {
    const entry = state.playerNotes[p.id];
    if (!entry) return;
    const tag = `#${idx + 1} ${p.name}`;
    if (entry.trust === 'wolf_lock' || entry.trust === 'suspicious') {
      suspects.push(entry.trust === 'wolf_lock' ? `${tag} (🐺!)` : `${tag} (?)`);
    } else if (entry.trust === 'trusted') {
      trusted.push(tag);
    }
  });

  const parts: string[] = [];
  if (suspects.length > 0) {
    parts.push(
      lang === 'vi'
        ? `Nghi Sói: ${suspects.join(', ')}`
        : `Suspects: ${suspects.join(', ')}`
    );
  }
  if (trusted.length > 0) {
    parts.push(
      lang === 'vi'
        ? `Tin tưởng: ${trusted.join(', ')}`
        : `Trusted: ${trusted.join(', ')}`
    );
  }
  if (state.freeText.trim()) {
    parts.push(state.freeText.trim().slice(0, 90));
  }

  if (parts.length === 0) {
    return lang === 'vi'
      ? '📒 Nhật ký: Mình đang quan sát thêm manh mối quanh lửa trại!'
      : '📒 Log: Still observing clues around the campfire!';
  }

  return `📒 ${parts.join(' · ')}`;
}

/** Living non-wolf players sleep at night; dead Ghosts and living wolves keep private night voice channels open. */
export function isVoiceMicLockedAtNight(isAlive: boolean, phase: Phase, roleId?: RoleId): boolean {
  return isAlive && phase === 'night' && roleId !== 'werewolf' && roleId !== 'wolf_pup';
}

/**
 * A mic switched on belongs to one voice channel of one match in one room: the mic is turned off whenever this key
 * changes, so words meant for one audience (wolf pack, ghosts, village) never carry over to another.
 * '' outside a match (pause keeps it); the match part is sticky while the view is briefly missing, e.g. on reconnect.
 * The result screen is a session of its own: voice stays up (the server puts everyone in 'living'), the mic starts off.
 */
export function micSessionKey(
  prev: string,
  shellState: string,
  roomId: string,
  matchId: number | undefined,
  channel: VoicePlan['session'],
  /** The room whose lobby we sit in after a match: same audience as the result screen, so the mic stays as it was. */
  lobbyRoom?: string | null
): string {
  if (lobbyRoom) return prev.startsWith(`${lobbyRoom}:`) && prev.endsWith(':result') ? prev : `${lobbyRoom}:lobby:result`;
  if (shellState !== 'playing' && shellState !== 'paused' && shellState !== 'gameover') return '';
  const match = matchId ?? (prev.startsWith(`${roomId}:`) ? prev.slice(roomId.length + 1).split(':')[0] : '');
  return `${roomId}:${match}:${channel}${shellState === 'gameover' ? ':result' : ''}`;
}

/**
 * A Wolf may hold the mic open from the village tab to the pack's (their own click), and from the pack tab into the
 * night. Every other change of `micSessionKey` switches it off.
 */
export function keepsMic(prev: string, next: string): boolean {
  if (prev === next) return true;
  if (prev.endsWith(':living')) return next === `${prev.slice(0, -'living'.length)}wolf`;
  return prev.endsWith(':wolf') && next === `${prev}-night`;
}

export interface VoicePlan {
  /** What the main link joins (what every client had before the second link existed); null: none. */
  main: 'living' | 'ghost' | 'wolf' | null;
  /** The second link: the pack's own, or the village a ghost only listens to. */
  side: 'wolf' | 'living' | null;
  /** Who an open mic speaks to. */
  audience: 'living' | 'ghost' | 'wolf' | 'locked';
  /** Which link carries the mic; null: nowhere (never the village instead of the pack). */
  mic: 'main' | 'side' | null;
  /** The audience as `micSessionKey` takes it: an open mic lives on only where `keepsMic` says. */
  session: VoicePlan['audience'] | 'wolf-night';
}

/**
 * `inPack` follows the pack chat (a Cursed turned last night is not in it yet). `packTab`: the chat is open on the
 * pack's tab. `linked`: the server knows the second link.
 */
export function voicePlan(v: { isAlive: boolean; phase: Phase; inPack: boolean; packTab: boolean; linked: boolean }): VoicePlan {
  const night = v.phase === 'night';
  const plan = (main: VoicePlan['main'], side: VoicePlan['side'], audience: VoicePlan['audience'], mic: VoicePlan['mic']): VoicePlan =>
    ({ main, side, audience, mic, session: audience === 'wolf' && night ? 'wolf-night' : audience });
  if (v.phase === 'game_over' || v.phase === 'lobby') return plan('living', null, 'living', 'main');
  if (!v.isAlive) return plan('ghost', v.linked && !night ? 'living' : null, 'ghost', 'main');
  if (!v.inPack) return night ? plan(null, null, 'locked', null) : plan('living', null, 'living', 'main');
  const audience = night || v.packTab ? 'wolf' : 'living';
  if (v.linked) return plan(night ? null : 'living', 'wolf', audience, audience === 'wolf' ? 'side' : 'main');
  // A server from before the second link: by night its main link is the pack's, so the mic works as it always did;
  // by day it is the village's, and the mic never leaves it for the pack.
  return plan(night ? 'wolf' : 'living', null, audience, night || audience === 'living' ? 'main' : null);
}

/** Resolves the client voice channel; post-game ('game_over') reunites everyone in 'living'. */
export function resolveClientVoiceChannel(
  isAlive: boolean,
  phase: Phase,
  roleId?: RoleId
): 'living' | 'ghost' | 'wolf' {
  if (phase === 'game_over') return 'living';
  if (!isAlive) return 'ghost';
  if (phase === 'night' && (roleId === 'werewolf' || roleId === 'wolf_pup')) return 'wolf';
  return 'living';
}

/** Auto-generated guest names, including the longer ones older builds stored. */
export const AUTO_GUEST_NAME = /^(?:Khách|Guest|Người Chơi|Player)\s+#?(\d+)$/;

/** `Khách N` <-> `Guest N`; leaves custom nicknames untouched. */
export function localizeAutoGuestName(name: string, nextLang: Language): string {
  const m = AUTO_GUEST_NAME.exec((name || '').trim());
  if (!m) return name;
  return `${nextLang === 'en' ? 'Guest' : 'Khách'} ${m[1]}`;
}
