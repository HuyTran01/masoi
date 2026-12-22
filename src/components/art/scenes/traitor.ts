// Traitor: bows politely behind a grinning Teu mask, a dagger held behind the back.
import {
  CUT, DET, HOE, INK, IVORY, OUT, SKIN, SON,
  arm, card, circle, fill, fist, hatch, comb, ink, knife, line, part, band, shape,
} from '../kit.ts';

export const traitor = () => {
  // one step lighter than the card's ink colour, so the print still reads at 72 px
  const field = '#8c6a4c';
  const robe = '#6d5585';
  const carved = '#d3c4e2';

  // four-leaf folding screen, two beast eyes in the gap
  const back =
    [92, 160, 228].map((x, i) => part(`M${x} ${i % 2 ? 44 : 58}L${x + 60} ${i % 2 ? 58 : 44}V370H${x}Z`, '#eab77c')).join('') +
    line('M104 76V350M140 68V350M172 68V350M208 76V350M240 76V350M276 68V350', CUT, '#fbe3b8') +
    part('M14 172L92 160V370H14Z', '#eab77c') +
    ink(knife([28, 102], [40, 90], [54, 100], 5) + knife([66, 100], [78, 90], [92, 102], 5), HOE) +
    circle(41, 97, 2.5, INK) +
    circle(79, 97, 2.5, INK);

  // back arm with the dagger, painted first so the body hides its shoulder
  const hand = fist(82, 280, 6, { rot: 35 });
  const rear = arm([128, 208], [28, 228], hand.wrist, { col: robe, carve: carved, w: [18, 15, 13] });
  const dagger =
    '<g transform="translate(82 280) rotate(35)">' +
    band('M0-20V22', '#8a4428', 11) +
    circle(0, -24, 7, HOE, DET) +
    part('M-20 22Q0 14 20 22L18 30H-18Z', HOE) +
    part('M-12 30H12Q14 62-6 84Q-14 62-12 30Z', '#dfe3dc', OUT) +
    line('M0 34Q2 56-4 72', CUT) +
    '</g>';

  // bowing body: back humped, head pushed forward
  const body =
    shape('M46 400Q60 250 118 196Q160 172 196 214Q222 262 214 400Z', robe) +
    hatch([...comb([96, 244], [70, 372], 6, 34, 112, 98), ...comb([188, 270], [196, 374], 5, 30, 76, 86)], carved) +
    band('M80 318Q146 340 213 316', SON, 9);

  const head =
    part('M112 130C112 96 138 80 164 82C196 84 212 108 210 140C208 176 184 196 158 194C130 192 112 166 112 130Z', SKIN, OUT) +
    part('M106 142C98 90 128 66 166 68C200 70 220 90 218 122Q196 100 166 102Q134 104 128 150Q116 160 106 142Z', '#17121a', OUT) +
    band('M112 108Q160 76 214 108', '#17121a', 8) +
    // the one eye that shows past the mask, and a red tongue at the corner of the mouth
    ink(knife([128, 134], [140, 122], [154, 136], 4) + knife([126, 120], [140, 110], [158, 124], 3)) +
    circle(144, 136, 4, INK) +
    ink(knife([134, 166], [148, 178], [166, 168], 3), INK) +
    part('M150 172q3 10 10 8q5-3 3-10z', SON, CUT);

  const hold = fist(222, 256, 5, { flip: -1, rot: 30 });
  const front = arm([190, 228], [250, 308], hold.wrist, { col: robe, carve: carved });

  const M = 'M168 170C168 138 190 120 218 120C246 120 268 138 268 170C268 204 246 228 218 228C190 228 168 204 168 170Z';
  const mask =
    band('M220 224 224 292', '#8a4428', 7) +
    part(M, '#f7dfb8', OUT) +
    part('M178 140Q166 108 192 112Q196 126 204 124Q214 100 232 108Q228 122 236 124Q252 108 262 120Q262 134 254 140Q220 122 178 140Z', '#17121a') +
    ink(
      knife([185, 165], [197, 148], [211, 164], 5) +
        knife([227, 164], [240, 148], [253, 165], 5) +
        knife([218, 170], [228, 186], [212, 186], 2.4),
    ) +
    circle(187, 186, 10, '#d9604a') +
    circle(250, 186, 10, '#d9604a') +
    part('M192 196Q218 204 246 196Q238 222 218 222Q198 222 192 196Z', '#6e130f') +
    fill('M198 199Q218 205 240 199L236 206Q218 211 202 206Z', IVORY);

  // the lacquer screen behind him carries the ink contour
  const figure =
    rear.sleeve +
    body +
    dagger +
    hand.art +
    rear.cuff +
    head +
    front.sleeve +
    // flank of the robe over the sleeve's lower root: no loose line beside the mask
    fill('M168 232L184 228L204 260L190 272L166 244Z', robe) +
    // the deep hanging sleeve of the ao: round elbow, grown out of the flank
    fill('M196 212Q244 222 264 276Q284 322 254 338Q230 350 200 336L196 262Z', robe) +
    line('M196 212Q244 222 264 276Q284 322 254 338Q232 349 204 338Q192 320 204 300Q216 286 236 282') +
    hatch([[244, 272, 40, 68], [220, 316, 30, 24]], carved) +
    mask +
    hold.art +
    // mouth of that sleeve: one rim round the wrist, no side strokes to stick out
    fill('M252.5 252Q236 262 235 282Q250 292 264 276Q261 261 252.5 252Z', robe) +
    line('M234 232Q256 250 264 276Q250 292 235 282Q236 262 252.5 252') +
    line('M249 266Q244 272 244 279', CUT, carved);

  return card(field, back, figure);
};
