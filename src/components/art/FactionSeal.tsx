import React from 'react';
import type { Faction } from '../../types/game.ts';
import { factionSealMarkup } from './ink.ts';

/** Faction seal: temple roof / claw marks / whirl. Differs by shape and colour. */
export const FactionSeal: React.FC<{ faction: Faction; className?: string; size?: number; label?: string }> = ({
  faction,
  className,
  size = 40,
  label,
}) => (
  <svg
    viewBox="0 0 54 54"
    width={size}
    height={size}
    className={className}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    data-faction-seal={faction}
    dangerouslySetInnerHTML={{ __html: factionSealMarkup(faction) }}
  />
);
