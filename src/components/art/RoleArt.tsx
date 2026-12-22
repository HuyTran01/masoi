import React from 'react';
import type { RoleId } from '../../types/game.ts';
import { roleArtMarkup } from './scenes/index.ts';

/**
 * Card face, 5:7, without any text: lay the role name over the blank plate
 * (left 5.6%, top 85.7%, width 88.8%, height 10.3%). Never mount it on a face-down card.
 * Decorative unless `label` is given.
 */
export const RoleArt: React.FC<{ role: RoleId; className?: string; label?: string }> = ({ role, className, label }) => (
  <svg
    viewBox="0 0 500 700"
    className={className}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    dangerouslySetInnerHTML={{ __html: roleArtMarkup(role) }}
  />
);
