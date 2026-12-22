import { useEffect, type RefObject } from 'react';

/** A sideways strip with more seats than fit fades at the edge that hides some. */
export function useScrollFade(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const paint = () => {
      // the wrapped grid never scrolls; badges overhanging its edge are not "more seats"
      if (getComputedStyle(el).overflowX !== 'auto') {
        el.style.maskImage = '';
        return;
      }
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      el.style.maskImage =
        left || right
          ? `linear-gradient(to right, ${left ? 'transparent, #000 48px' : '#000'}, ${right ? '#000 calc(100% - 48px), transparent' : '#000'})`
          : '';
    };
    paint();
    el.addEventListener('scroll', paint, { passive: true });
    window.addEventListener('resize', paint);
    return () => {
      el.removeEventListener('scroll', paint);
      window.removeEventListener('resize', paint);
    };
  });
}
