import type { ReactNode } from 'react';

interface TabsProps<T extends string> {
  /** [id, label, data-testid?] */
  tabs: ReadonlyArray<readonly [T, ReactNode, string?]>;
  active: T;
  onSelect: (id: T) => void;
  label: string;
}

/** Art bible 6.9: a row of 44px tabs; arrows move between them. */
export function Tabs<T extends string>({ tabs, active, onSelect, label }: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex border-b-2 border-edge"
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        const next = (tabs.findIndex(([id]) => id === active) + step + tabs.length) % tabs.length;
        onSelect(tabs[next][0]);
        (e.currentTarget.children[next] as HTMLElement).focus();
      }}
    >
      {tabs.map(([id, text, testId]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={active === id}
          tabIndex={active === id ? 0 : -1}
          data-testid={testId}
          onClick={() => onSelect(id)}
          className={`ui-press flex-1 [@media(max-height:500px)]:flex-auto min-w-0 [@media(max-height:500px)]:min-w-[44px] min-h-[44px] px-1 text-body [@media(max-height:500px)]:text-caption whitespace-nowrap cursor-pointer border-b-4 ${active === id ? 'border-accent bg-surface-2 font-bold text-fg' : 'border-transparent text-fg-muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
