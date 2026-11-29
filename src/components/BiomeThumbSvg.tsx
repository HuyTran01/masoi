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
};

export const BiomeThumbSvg: React.FC<{ biome: AgrouMapBiome; className?: string }> = ({
  biome,
  className = 'w-11 h-7 rounded-md shrink-0 border border-white/15',
}) => {
  if (biome === 'frostpeak') {
    return (
      <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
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
      <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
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
    <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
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
