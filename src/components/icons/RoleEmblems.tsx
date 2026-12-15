import React from 'react';
import { RoleId } from '../../types/game';

// Unified 24x24 stroke emblems for all 13 roles (replaces OS emoji in controls).
const P: Record<RoleId, React.ReactNode> = {
  villager: (
    <>
      <path d="M3 11l9-7 9 7" />
      <path d="M5.5 10v9.5h13V10" />
      <path d="M10 19.5v-5h4v5" />
    </>
  ),
  werewolf: (
    <>
      <path d="M4 3l4.5 3.5h7L20 3v8.5c0 5-3.5 8.5-8 9.5-4.5-1-8-4.5-8-9.5z" />
      <path d="M8.5 11l2 1M15.5 11l-2 1" />
      <path d="M10 16l2 1.5 2-1.5" />
    </>
  ),
  wolf_pup: (
    <>
      <path d="M5 5l3.5 2.5h7L19 5v7c0 4-3 6.5-7 7.5C8 18.5 5 16 5 12z" />
      <path d="M9 11.5l1.5.8M15 11.5l-1.5.8" />
      <circle cx="12" cy="15.5" r="1" />
    </>
  ),
  seer: (
    <>
      <circle cx="12" cy="10" r="6.5" />
      <path d="M8.5 7.5a4.5 4.5 0 013-1.5" />
      <path d="M7 20.5h10M9 17l-1 3.5M15 17l1 3.5" />
    </>
  ),
  bodyguard: (
    <>
      <path d="M12 3l8 3v6c0 4.5-3.2 7.5-8 9-4.8-1.5-8-4.5-8-9V6z" />
      <path d="M12 8v8M8.5 11.5h7" />
    </>
  ),
  witch: (
    <>
      <path d="M9.5 3h5M10.5 3v5.5L5 18.5a2 2 0 001.8 3h10.4a2 2 0 001.8-3L13.5 8.5V3" />
      <path d="M7.5 15h9" />
      <circle cx="11" cy="18" r=".6" />
      <circle cx="14" cy="17" r=".6" />
    </>
  ),
  hunter: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
    </>
  ),
  cupid: (
    <>
      <path d="M12 20.5C6 16.5 3.5 13 3.5 9.5A4.5 4.5 0 0112 8a4.5 4.5 0 018.5 1.5c0 3.5-2.5 7-8.5 11z" />
      <path d="M3 21L21 3M16 3h5v5" />
    </>
  ),
  tanner: (
    <>
      <path d="M4 5c5 1.5 11 1.5 16 0v6c0 5-3.5 8.5-8 9.5-4.5-1-8-4.5-8-9.5z" />
      <path d="M8 10.5q1.5-1.5 3 0M13 10.5q1.5-1.5 3 0" />
      <path d="M8.5 15.5q3.5 3 7 0" />
    </>
  ),
  elder: (
    <>
      <path d="M3.5 18.5L2.5 7l5 4.5L12 4l4.5 7.5 5-4.5-1 11.5z" />
      <path d="M3.5 21.5h17" />
    </>
  ),
  doppelganger: (
    <>
      <ellipse cx="12" cy="11" rx="6.5" ry="8" />
      <path d="M12 3v16M12 21v1.5M7 22h10" />
      <path d="M9 9.5l-2 3M15 9.5l2 3" />
    </>
  ),
  cursed: (
    <>
      <path d="M15.5 3.5A9 9 0 1020.5 15 7 7 0 0115.5 3.5z" />
      <path d="M17 13l.7 1.5 1.5.7-1.5.7L17 17.5l-.7-1.6-1.5-.7 1.5-.7z" />
    </>
  ),
  traitor: (
    <>
      <path d="M14.5 3.5L20.5 3.5 20.5 9.5 9.5 20.5 3.5 20.5 3.5 14.5z" />
      <path d="M7 14l3 3M4 20l3-3" />
    </>
  ),
};

export const RoleEmblem: React.FC<{ roleId: RoleId; className?: string; strokeWidth?: number }> = ({
  roleId,
  className = 'w-5 h-5',
  strokeWidth = 1.8,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    data-role-emblem={roleId}
    className={className}
  >
    {P[roleId] ?? P.villager}
  </svg>
);
