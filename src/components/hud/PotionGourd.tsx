/**
 * The two gourds of the Witch card: red with a paper stopper (cure), ink purple with a skull (poison).
 * They differ in shape and mark, not only colour.
 */
export function PotionGourd({ kind, spent }: { kind: 'cure' | 'poison'; spent: boolean }) {
  return (
    <svg viewBox="-48 -72 96 164" className={`h-10 w-6 shrink-0 [@media(max-height:699px)]:h-8 ${spent ? 'opacity-50' : ''}`} aria-hidden>
      <path
        d="M-9-60H9Q8-54 14-50C28-40 26-20 12-10Q9 0 14 8C34 16 42 34 40 52C38 76 20 86 0 86C-20 86-38 76-40 52C-42 34-34 16-14 8Q-9 0-12-10C-26-20-28-40-14-50Q-8-54-9-60Z"
        className={`${kind === 'cure' ? 'fill-son' : 'fill-[#2a1530]'} stroke-ivory`}
        strokeWidth="6"
        strokeLinejoin="round"
      />
      {kind === 'cure' ? (
        <path d="M-10-70H10V-58H-10ZM-6 36H6V46H16V58H6V68H-6V58H-16V46H-6Z" className="fill-ivory" />
      ) : (
        <>
          <path d="M0 18C-17 18-28 29-28 43C-28 52-23 58-17 61V74H17V61C23 58 28 52 28 43C28 29 17 18 0 18Z" className="fill-ivory" />
          <path d="M-17 38a7 7 0 1 0 14 4a7 7 0 1 0-14-4ZM17 38a7 7 0 1 1-14 4a7 7 0 1 1 14-4ZM0 49L-4 57H4ZM-7 64H-3V74H-7ZM3 64H7V74H3Z" className="fill-[#2a1530]" />
        </>
      )}
      {spent && <path d="M-38 80L38-58" className="stroke-fg" strokeWidth="9" />}
    </svg>
  );
}
