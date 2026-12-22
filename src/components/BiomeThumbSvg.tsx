import React from 'react';
import { AgrouMapBiome } from '../game/agrouMechanics';
import { Language } from '../types/game';

export const BIOME_DESCRIPTIONS: Record<AgrouMapBiome, Record<Language, string>> = {
  forest: {
    vi: 'Nhà gỗ kiểm lâm, totem cú rừng, đèn lồng ấm & vạc lửa trại giữa rừng cổ thụ',
    en: 'Timber ranger cabin, carved owl totem, string lanterns & cauldron campfire',
  },
  frostpeak: {
    vi: 'Nhà dài Bắc Âu, lều tuyết Igloo, cột băng cổ ngữ, hồ băng & cực quang lung linh',
    en: 'Nordic Viking longhouse, glowing igloos, runic ice monoliths, glacial tarn & aurora',
  },
  autumn: {
    vi: 'Đồi cỏ xanh mướt, suối trong, đại thụ cổ & đom đóm bay lấp lánh',
    en: 'Rolling emerald meadow, sparkling blue river, ancient oaks & fireflies',
  },
  cau_vang: {
    vi: 'Đôi bàn tay đá khổng lồ nâng Cầu Vàng uốn lượn giữa rừng núi & biển mây Bà Nà',
    en: 'Monumental stone hands cradling the curved Golden Bridge above Ba Na Hills clouds',
  },
  ha_long: {
    vi: 'Đảo đá vôi sừng sững trên mặt vịnh ngọc bích, làng chài nổi, cầu gỗ & thuyền buồm',
    en: 'Limestone karst islands on emerald water, floating village piers & junk sailboats',
  },
  son_doong: {
    vi: 'Vòm hang khổng lồ, giếng trời rọi nắng, rừng nguyên sinh & sông ngầm xanh ngọc',
    en: 'Colossal cave chamber, doline sunbeam, underground jungle & turquoise cave stream',
  },
  san_dinh: {
    vi: 'Đình làng mái cong, cây đa, ao sen và lũy tre quanh sân gạch',
    en: 'Village temple, banyan, lotus pond and bamboo around a brick courtyard',
  },
  hoi_an: {
    vi: 'Nhà cổ tường vàng ngói đỏ, Chùa Cầu bắc qua sông Hoài, đèn lồng lụa & thuyền hoa đăng',
    en: 'Ochre shophouses, Japanese Covered Bridge, silk lanterns & canal boats',
  },
};

export const BiomeThumbSvg: React.FC<{ biome: AgrouMapBiome; className?: string }> = ({
  biome,
  className = 'w-11 h-7 rounded-md shrink-0 border border-white/15',
}) => {
  if (biome === 'cau_vang') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="bt-cauvang-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4c88b8" />
            <stop offset="60%" stopColor="#9ed0e8" />
            <stop offset="100%" stopColor="#eaf5fc" />
          </linearGradient>
        </defs>
        <rect width="64" height="40" fill="url(#bt-cauvang-sky)" />
        {/* Layered Ba Na mountain ridges */}
        <polygon points="0,36 16,16 34,36" fill="#2d5f47" />
        <polygon points="28,36 48,14 64,34 64,40 28,40" fill="#234d39" />
        {/* Cloud sea */}
        <ellipse cx="14" cy="31" rx="14" ry="4" fill="#ffffff" opacity="0.72" />
        <ellipse cx="48" cy="32" rx="16" ry="4.5" fill="#ffffff" opacity="0.78" />
        {/* Curved Golden Bridge */}
        <path d="M 3 23 Q 32 14 61 23" stroke="#eab308" strokeWidth="4.2" fill="none" strokeLinecap="round" />
        <path d="M 3 21.5 Q 32 12.5 61 21.5" stroke="#fef08a" strokeWidth="1.2" fill="none" />
        {/* Giant weathered stone hands supporting the bridge */}
        <path d="M 19 37 L 23 22 L 28 21 L 25 37 Z" fill="#9ca3af" />
        <path d="M 39 37 L 36 21 L 41 22 L 45 37 Z" fill="#8b929c" />
        <rect x="21" y="19" width="2.2" height="5" rx="1" fill="#d1d5db" />
        <rect x="40.5" y="19" width="2.2" height="5" rx="1" fill="#d1d5db" />
        {/* Campfire terrace foreground */}
        <rect y="33" width="64" height="7" fill="#3f6b2e" />
        <circle cx="32" cy="36" r="3" fill="#f97316" />
        <circle cx="32" cy="35.3" r="1.4" fill="#fde047" />
      </svg>
    );
  }
  if (biome === 'ha_long') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="bt-halong-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5aa4b5" />
            <stop offset="65%" stopColor="#a7dce0" />
            <stop offset="100%" stopColor="#ddf4f2" />
          </linearGradient>
        </defs>
        <rect width="64" height="40" fill="url(#bt-halong-sky)" />
        {/* Distant karst silhouette */}
        <polygon points="2,27 8,12 16,14 21,27" fill="#4f7c73" />
        <polygon points="44,27 50,9 58,13 62,27" fill="#3e6b62" />
        {/* Twin limestone karst islands with green caps */}
        <polygon points="22,28 27,13 33,15 35,28" fill="#7c857e" />
        <ellipse cx="29" cy="14" rx="5" ry="3.2" fill="#256338" />
        <polygon points="36,28 40,16 44,17 45,28" fill="#8b918a" />
        <ellipse cx="41" cy="16.5" rx="3.5" ry="2.2" fill="#2e7340" />
        {/* Emerald bay water */}
        <rect y="26" width="64" height="14" fill="#0f766e" />
        <path d="M 6 31 Q 18 29 30 31 T 56 31" stroke="#5eead4" strokeWidth="1" fill="none" opacity="0.65" />
        {/* Junk sailboat & floating pier */}
        <polygon points="10,27 16,27 15,30 11,30" fill="#6b3e22" />
        <polygon points="13,18 17,26 12,26" fill="#c25932" />
        <rect x="24" y="32" width="18" height="4" fill="#92633b" />
        <circle cx="33" cy="34" r="2.8" fill="#f97316" />
        <circle cx="33" cy="33.4" r="1.3" fill="#fef08a" />
      </svg>
    );
  }
  if (biome === 'son_doong') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <rect width="64" height="40" fill="#1e2220" />
        {/* Cave arch ceiling & doline skylight opening */}
        <path d="M 0 0 L 64 0 L 64 40 L 0 40 Z" fill="#292420" />
        <ellipse cx="33" cy="4" rx="13" ry="6" fill="#bce8d8" />
        {/* Dramatic angled sunlight shaft */}
        <polygon points="22,4 44,4 50,34 15,34" fill="#d9f99d" opacity="0.24" />
        <polygon points="27,4 39,4 42,32 23,32" fill="#fef9c3" opacity="0.28" />
        {/* Cave rock walls & stalagmites */}
        <polygon points="0,40 0,8 14,15 10,40" fill="#473e35" />
        <polygon points="64,40 64,7 50,14 54,40" fill="#3e362e" />
        {/* Underground jungle mound & turquoise cave pool */}
        <ellipse cx="34" cy="31" rx="15" ry="6" fill="#2f6f36" />
        <ellipse cx="32" cy="28" rx="8" ry="4" fill="#4d9a44" />
        <ellipse cx="18" cy="35" rx="11" ry="3.2" fill="#14b8a6" />
        <rect y="35" width="64" height="5" fill="#54473a" />
        <circle cx="44" cy="35" r="2.9" fill="#f97316" />
        <circle cx="44" cy="34.4" r="1.4" fill="#fde047" />
      </svg>
    );
  }
  if (biome === 'san_dinh') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <rect width="64" height="40" fill="#182450" />
        <circle cx="47" cy="13" r="9" fill="#f4ebd0" />
        <path d="M4 24 Q10 22 13 16 Q22 12 32 16 Q35 22 41 24 Z" fill="#8e4a2e" />
        <path d="M11 24h23v7H11z" fill="#c8321f" />
        <path d="M15 24v7M22 24v7M30 24v7" stroke="#1e1a17" strokeWidth="1.5" />
        <rect y="31" width="64" height="9" fill="#5a3a38" />
        <ellipse cx="50" cy="34" rx="10" ry="3" fill="#24405a" />
        <circle cx="34" cy="36" r="2.6" fill="#f97316" />
      </svg>
    );
  }
  if (biome === 'hoi_an') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="bt-hoian-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#43386b" />
            <stop offset="55%" stopColor="#c47852" />
            <stop offset="100%" stopColor="#f5c686" />
          </linearGradient>
        </defs>
        <rect width="64" height="40" fill="url(#bt-hoian-sky)" />
        {/* Yellow ochre shophouses */}
        <rect x="2" y="15" width="18" height="16" fill="#e5b449" />
        <polygon points="0,15 11,9 22,15" fill="#9a3e28" />
        <rect x="6" y="19" width="4" height="5" fill="#59321b" />
        <rect x="13" y="19" width="4" height="5" fill="#59321b" />
        <rect x="44" y="14" width="18" height="17" fill="#dfa93d" />
        <polygon points="42,14 53,8 64,14" fill="#a8442a" />
        <rect x="48" y="18" width="4" height="5" fill="#59321b" />
        {/* Canal & Japanese Covered Bridge (Chùa Cầu) */}
        <rect y="28" width="64" height="12" fill="#2c6b66" />
        <path d="M 19 29 Q 32 23 45 29 L 45 32 L 19 32 Z" fill="#8f3827" />
        <path d="M 17 24 Q 32 16 47 24" stroke="#b5442b" strokeWidth="4.2" fill="none" />
        <rect x="27" y="16" width="10" height="4" rx="1" fill="#7c2d12" />
        {/* Silk lanterns string */}
        <path d="M 18 14 Q 32 19 46 14" stroke="#3b2214" strokeWidth="0.8" fill="none" />
        <circle cx="24" cy="16.5" r="2.1" fill="#ef4444" />
        <circle cx="32" cy="17.5" r="2.2" fill="#facc15" />
        <circle cx="40" cy="16.5" r="2.1" fill="#ec4899" />
        {/* River lantern & campfire */}
        <circle cx="14" cy="34" r="1.4" fill="#fef08a" />
        <circle cx="50" cy="35" r="1.4" fill="#fdba74" />
        <circle cx="32" cy="36" r="2.6" fill="#f97316" />
      </svg>
    );
  }
  if (biome === 'frostpeak') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="bt-frost-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f172a" />
            <stop offset="55%" stopColor="#1e3a5f" />
            <stop offset="100%" stopColor="#7dd3fc" />
          </linearGradient>
        </defs>
        <rect width="64" height="40" fill="url(#bt-frost-sky)" />
        {/* Aurora Borealis ribbons */}
        <path d="M 0 11 Q 18 3 36 10 T 64 7" stroke="#34d399" strokeWidth="3" fill="none" opacity="0.7" />
        <path d="M 4 15 Q 24 8 44 14 T 64 11" stroke="#38bdf8" strokeWidth="2" fill="none" opacity="0.6" />
        {/* Jagged peaks */}
        <polygon points="0,33 16,12 30,33" fill="#64748b" />
        <polygon points="16,12 21,19 12,20" fill="#f8fafc" />
        <polygon points="34,33 50,9 64,33" fill="#475569" />
        <polygon points="50,9 55,17 45,18" fill="#ffffff" />
        {/* Snow ground + Frozen tarn */}
        <rect y="29" width="64" height="11" fill="#dbeafe" />
        <ellipse cx="52" cy="34" rx="8" ry="2.6" fill="#38bdf8" />
        {/* Nordic Longhouse + Igloo + Ice monolith */}
        <polygon points="7,31 15,21 23,31" fill="#3b302a" />
        <polyline points="7,31 15,21 23,31" stroke="#f8fafc" strokeWidth="1.6" fill="none" />
        <rect x="13.5" y="26.5" width="3" height="4" fill="#fbbf24" />
        <polygon points="41,31 44,18 47,31" fill="#7dd3fc" />
        {/* Viking runic brazier */}
        <circle cx="31" cy="32" r="4" fill="#f97316" />
        <circle cx="31" cy="31" r="1.9" fill="#fde047" />
      </svg>
    );
  }
  if (biome === 'autumn') {
    return (
      <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="bt-meadow-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b76b8" />
            <stop offset="65%" stopColor="#7cc4f5" />
            <stop offset="100%" stopColor="#cfeaff" />
          </linearGradient>
        </defs>
        <rect width="64" height="40" fill="url(#bt-meadow-sky)" />
        {/* Rolling emerald meadow hills */}
        <ellipse cx="14" cy="31" rx="22" ry="10" fill="#4f8a32" />
        <ellipse cx="52" cy="31" rx="22" ry="10" fill="#3f7328" />
        <rect y="28" width="64" height="12" fill="#548a32" />
        {/* Sparkling blue river */}
        <path
          d="M 42 26 Q 36 31 46 35 Q 52 38 58 40 L 46 40 Q 38 36 33 32 Q 30 29 36 26 Z"
          fill="#38bdf8"
        />
        <path d="M 40 28 Q 37 31 44 34" stroke="#e0f2fe" strokeWidth="1" fill="none" opacity="0.85" />
        {/* Ancient oaks */}
        <rect x="11.5" y="24" width="2.8" height="7" fill="#5c3d24" />
        <ellipse cx="13" cy="20" rx="8.5" ry="6.5" fill="#2f6627" />
        <ellipse cx="15" cy="18.5" rx="5.5" ry="4.5" fill="#5a943c" />
        <rect x="52.5" y="24" width="2.6" height="6.5" fill="#5c3d24" />
        <ellipse cx="54" cy="20.5" rx="7.5" ry="5.5" fill="#2c5e24" />
        {/* Golden fireflies & campfire */}
        <circle cx="24" cy="14" r="1.2" fill="#fde047" opacity="0.95" />
        <circle cx="43" cy="11" r="1.1" fill="#fef08a" opacity="0.9" />
        <circle cx="34" cy="17" r="0.9" fill="#fde047" opacity="0.85" />
        <circle cx="27" cy="32" r="4" fill="#ea580c" />
        <circle cx="27" cy="31" r="2" fill="#fef08a" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="bt-forest-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#172538" />
          <stop offset="58%" stopColor="#2c4a3e" />
          <stop offset="100%" stopColor="#3d5c35" />
        </linearGradient>
      </defs>
      <rect width="64" height="40" fill="url(#bt-forest-sky)" />
      {/* Towering redwoods */}
      <rect x="6" y="8" width="4" height="24" fill="#5c3621" />
      <polygon points="2,18 8,4 14,18" fill="#14532d" />
      <rect x="52" y="9" width="4" height="23" fill="#5c3621" />
      <polygon points="48,19 54,5 60,19" fill="#166534" />
      <rect y="29" width="64" height="11" fill="#3b5328" />
      {/* Ranger log cabin with warm window */}
      <rect x="14" y="23" width="12" height="8" fill="#7c4a26" />
      <polygon points="12,23 20,17 28,23" fill="#3f2b1d" />
      <rect x="18" y="25.5" width="3.5" height="3.5" fill="#fbbf24" />
      {/* Owl totem & string lantern dots */}
      <rect x="44" y="21" width="2.5" height="10" fill="#8b5a2b" />
      <rect x="41.5" y="23.5" width="7.5" height="1.8" fill="#a87c4f" />
      <circle cx="31" cy="21" r="1.4" fill="#fde047" />
      {/* Cauldron campfire */}
      <circle cx="33" cy="31" r="4.5" fill="#ea580c" />
      <circle cx="33" cy="30" r="2.2" fill="#fde047" />
    </svg>
  );
};
