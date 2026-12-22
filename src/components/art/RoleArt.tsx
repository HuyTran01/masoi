import React from 'react';
import type { RoleId } from '../../types/game.ts';
import { roleArtMarkup } from './scenes/index.ts';

/**
 * Picture part of the card face, 300x380, no text. The card is 300x500: put name, faction and one
 * sentence as HTML in the 300x120 paper block below. Never mount it on a face-down card.
 * Decorative unless `label` is given.
 */
export const RoleArt: React.FC<{ role: RoleId; className?: string; label?: string }> = ({ role, className, label }) => (
  <svg
    viewBox="0 0 300 380"
    className={className}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    dangerouslySetInnerHTML={{ __html: roleArtMarkup(role) }}
  />
);
