import React from 'react';
import { emblemMarkup } from '../art/emblems.ts';
import { RoleId } from '../../types/game';

interface RoleEmblemProps {
  role?: RoleId;
  /** Older name of `role`, still used by existing screens. */
  roleId?: RoleId;
  /** Rendered size in px; a w-/h- class wins over it. */
  size?: number;
  className?: string;
  /** Ignored: kept so screens written for the old line icons still compile. */
  strokeWidth?: number;
}

/** Solid two-colour role mark. Show it only to viewers allowed to know the role. */
export const RoleEmblem: React.FC<RoleEmblemProps> = ({ role, roleId, size = 40, className }) => {
  const id = role ?? roleId ?? 'villager';
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      aria-hidden="true"
      data-role-emblem={id}
      className={className}
      dangerouslySetInnerHTML={{ __html: emblemMarkup(id) }}
    />
  );
};
