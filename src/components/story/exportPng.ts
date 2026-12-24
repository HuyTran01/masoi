// "Lưu tranh": the scroll as one 1080 px wide PNG, built in the browser from the pictures on screen.
// Nothing is uploaded. Fonts travel inside the SVG, since an SVG drawn as an image cannot reach the page's.
import type { Language } from '../../types/game';
import type { StoryAward, StoryPage } from '../../game/matchStory';
import { logoWide } from '../art/logo.ts';
import { composeSheet, SHEET_W } from './sheet';
import strikeLatin from '../../styles/fonts/ProtestStrike-400-latin.woff2?url';
import strikeViet from '../../styles/fonts/ProtestStrike-400-vietnamese.woff2?url';
import pro600Latin from '../../styles/fonts/BeVietnamPro-600-latin.woff2?url';
import pro600Viet from '../../styles/fonts/BeVietnamPro-600-vietnamese.woff2?url';
import pro700Latin from '../../styles/fonts/BeVietnamPro-700-latin.woff2?url';
import pro700Viet from '../../styles/fonts/BeVietnamPro-700-vietnamese.woff2?url';

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const VIET = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
const FACES: Array<[string, number, string, string]> = [
  ['Protest Strike', 400, strikeLatin, LATIN],
  ['Protest Strike', 400, strikeViet, VIET],
  ['Be Vietnam Pro', 600, pro600Latin, LATIN],
  ['Be Vietnam Pro', 600, pro600Viet, VIET],
  ['Be Vietnam Pro', 700, pro700Latin, LATIN],
  ['Be Vietnam Pro', 700, pro700Viet, VIET],
];

const dataUrl = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${res.status}`);
  const blob = await res.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;,]*/, 'data:font/woff2'));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

/** The game's fonts as data, to travel inside an SVG. */
export async function fontFaces(extra: Array<[string, number, string, string]> = []): Promise<string> {
  const css = await Promise.all(
    [...FACES, ...extra].map(async ([family, weight, url, range]) => `@font-face{font-family:'${family}';font-weight:${weight};src:url(${await dataUrl(url)}) format('woff2');unicode-range:${range}}`),
  );
  return css.join('');
}

// WebKit refuses a canvas above about 16.7 million pixels.
const MAX_AREA = 16_000_000;

/** A self-contained SVG of the given size as a PNG, built in the browser. Nothing is uploaded. */
export async function svgToPng(svg: string, width: number, height: number): Promise<Blob> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  // ponytail: only a freak match is taller than the canvas limit; it is scaled down rather than cut.
  const k = Math.min(1, Math.sqrt(MAX_AREA / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * k);
  canvas.height = Math.round(height * k);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  // WebKit decodes fonts inside an SVG image late: draw once more after a moment.
  await new Promise((r) => setTimeout(r, 250));
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}

export async function renderStoryPng(root: HTMLElement, data: { pages: StoryPage[]; awards: StoryAward[]; lang: Language; winnerLine: string }): Promise<Blob> {
  const vi = data.lang === 'vi';
  const fontCss = await fontFaces();
  await Promise.all([600, 700].map((w) => document.fonts.load(`${w} 30px 'Be Vietnam Pro'`, 'Sói đỡ')));

  const serializer = new XMLSerializer();
  const pictures = [...root.querySelectorAll('svg[data-story-art]')].map((node) => {
    const copy = node.cloneNode(true) as SVGSVGElement;
    copy.removeAttribute('class');
    copy.setAttribute('width', '1000');
    // A print with a strip of small pictures underneath is taller than 4:3.
    copy.setAttribute('height', String((1000 * copy.viewBox.baseVal.height) / copy.viewBox.baseVal.width));
    return serializer.serializeToString(copy);
  });

  const ctx2d = document.createElement('canvas').getContext('2d')!;
  const { svg, height } = composeSheet({
    pictures,
    pages: data.pages,
    awards: data.awards,
    heading: vi ? 'Truyện ván này' : 'The tale of this match',
    dateLine: `${new Date().toLocaleDateString(vi ? 'vi-VN' : 'en-GB')} · ${data.winnerLine}`,
    awardsHeading: vi ? 'Bảng vàng' : 'Honours',
    logo: logoWide,
    fontCss,
    measure: (text, size, weight) => {
      ctx2d.font = `${weight} ${size}px 'Be Vietnam Pro', sans-serif`;
      return ctx2d.measureText(text).width;
    },
  });

  return svgToPng(svg, SHEET_W, height);
}

/** Share sheet where the browser can share a file, otherwise a download. 'again' = the tap went stale: tap once more. */
export async function deliverPng(blob: Blob, title: string, text?: string): Promise<'shared' | 'saved' | 'again' | 'cancelled'> {
  const name = `ma-soi-${new Date().toISOString().slice(0, 10)}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, ...(text ? { text } : {}) });
      return 'shared';
    } catch (e) {
      const why = (e as Error).name;
      if (why === 'AbortError') return 'cancelled';
      if (why === 'NotAllowedError') return 'again';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'saved';
}
