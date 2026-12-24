/**
 * "A homely name is easy to raise": somebody who has not named themselves gets a village nickname instead of a number.
 * No entry reads as part of another, nothing vulgar, no body, illness, poverty, region or gender jibe, no role or bot name.
 * Before adding one (10 characters at most): read it in "Đêm qua … đã chết" and "… bị treo cổ"; never "Cu" with a
 * tuber or a long fruit; no "Bé", "Mẹ" or "Bố".
 */
export const VILLAGE_NAMES: readonly string[] = `
  Cu Tèo, Cu Tí, Cu Tũn, Cu Bin, Cu Na, Cu Nghé, Cu Tôm, Cu Nhím, Cu Rơm,
  Cái Bống, Cái Mít, Cái Tẹo, Cái Tép, Cái Nụ, Cái Cún, Cái Thóc, Cái Nếp, Cái Chanh, Cái Khế, Cái Sen, Cái Cốm, Cái Thắm,
  Tí Sún, Tí Nị, Tí Chuột, Tí Điệu, Bờm,
  Út Mén, Út Cưng, Út Ráng, Út Thêm,
  Hai Cày, Hai Đò, Hai Nổ, Ba Gai, Ba Khía, Ba Hoa, Ba Phải, Tư Ếch, Tư Mắm, Tư Đờn, Tư Mía,
  Năm Xoài, Năm Chèo, Năm Lưới, Sáu Bảnh, Sáu Gáo, Sáu Vẹt, Bảy Chợ, Bảy Lì, Bảy Sậy, Tám Khéo, Tám Mận, Chín Nhịn, Chín Chum, Mười Tỏi, Mười Ớt,
  Bà Tám, Bà Cốm, Bà Trầu, Bà Chè, Bà Bún, Bà Đậu, Ông Bụt, Ông Ba Bị, Ông Cả, Ông Lái,
  Bác Mõ, Bác Xã, Bác Cai, Bác Nhiêu, Chú Cuội, Chú Tễu, Chú Mèo, Cô Tấm, Cô Cám, Cô Thơm, Cậu Ấm, Cậu Chiêu,
  Thím Hai, Thím Bảy, Mợ Ba, Dì Út, Anh Khoai, Anh Cuốc, Chị Gạo, Chị Cốc,
  Tám Chuyện, Chị Hằng, Chú Dế, Tí Toáy, Út Lém, Sáu Kèn, Bảy Trống, Tư Nhái, Cái Lụa
`.trim().split(/\s*[,\n]\s*/);

const key = (name: string) => name.normalize('NFC').trim().toLowerCase();
const POOL = new Set(VILLAGE_NAMES.map(key));

export const isVillageName = (name: string): boolean => POOL.has(key(name));

/** Would the two be mistaken for each other: the same, or one said inside the other as whole words. */
export const readsAlike = (a: string, b: string): boolean => {
  const [x, y] = [` ${key(a)} `, ` ${key(b)} `];
  return x.includes(y) || y.includes(x);
};

/** A name nobody in `taken` reads like. A room holds 20, so the pool never runs out in one. */
export function rollVillageName(taken: Iterable<string> = [], random: () => number = Math.random): string {
  const others = [...taken].filter((n) => n.trim());
  const free = VILLAGE_NAMES.filter((n) => !others.some((o) => readsAlike(n, o)));
  const from = free.length ? free : VILLAGE_NAMES;
  return from[Math.floor(random() * from.length)];
}

/** `count` names for seats nobody has named, none reading like another or like anything in `taken`. */
export function drawVillageNames(count: number, taken: Iterable<string> = [], random: () => number = Math.random): string[] {
  const used = [...taken];
  return Array.from({ length: count }, () => {
    const name = rollVillageName(used, random);
    used.push(name);
    return name;
  });
}

/** Names this app made up before the pool: a guest still carrying one gets a pool name instead. */
const OLD_MACHINE_NAME = /^(?:(?:Khách|Guest|Người Chơi|Player)\s+#?\d+|Thợ Săn(?: Đêm| #\d+))$/;
export const isOldMachineName = (name: string): boolean => OLD_MACHINE_NAME.test(name.trim());
