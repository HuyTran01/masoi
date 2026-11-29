# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Global Default Deny**: Any path not explicitly matched under `/databases/{database}/documents` is unconditionally denied (`allow read, write: if false;`).
2. **Identity Integrity (`player_accounts`)**: A `PlayerAccount` document at `/player_accounts/{accountId}` can only be read, created, updated, or deleted by a verified authenticated user whose `request.auth.uid == accountId` and `ownerId == request.auth.uid`.
3. **Path Variable Hardening**: All path IDs (`accountId`, `requestId`, `friendshipId`, `matchId`) must match `^[a-zA-Z0-9_\-]+$` with length `1..128` (and `friendshipId` must match `${userA}__${userB}` with `userA < userB`).
4. **Strict Schema & Key Allowlist**:
   - `player_accounts`: requires core fields `['ownerId', 'username', 'displayName', 'avatar', 'region', 'elo', 'matchesPlayed', 'wins', 'createdAt', 'updatedAt']` and allows only those plus bounded optional profile fields `['schemaVersion', 'bio', 'presenceStatus', 'mapBiome', 'avatarHat', 'cloakColor']`.
   - `friend_requests`: sender/receiver scoped reads; only verified `senderId` may create `status == 'pending'` with `senderId != receiverId`; receiver may transition `pending -> accepted|declined`, sender may cancel `pending -> declined` with `affectedKeys().hasOnly(['status', 'updatedAt'])`.
   - `friendships`: participant-scoped reads/deletes (`userA == uid || userB == uid`); create requires `userA < userB`, `friendshipId == userA + '__' + userB`, and caller is one of the two users; updates denied (immutable link).
   - `match_records`: strictly owner-scoped read/create/delete; immutable (updates denied); bounded numeric fields (`eloDelta` in `-100..100`, `rounds` in `1..50`, `playerCount` in `4..20`).
5. **Immutable Audit Fields & Server Timestamps**: `ownerId`, `username`, `senderId`, `receiverId`, and `createdAt` are immutable; all `createdAt` on create and `updatedAt` on write must equal `request.time`.

## 2. The "Dirty Dozen" Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Write**: `auth = null`, creating `/player_accounts/user_1` or `/friend_requests/fr_1`.
2. **Unverified Email Spoof**: `auth = { uid: 'user_1', token: { email_verified: false } }`, writing any document.
3. **Cross-User Identity Spoof**: `auth.uid = 'attacker_1'`, writing `ownerId: 'victim_1'` to `/player_accounts/victim_1` or `/match_records/m1`.
4. **Shadow Field Injection on Create**: Adding `isAdmin: true` to `/player_accounts/user_1`.
5. **Shadow Field Injection on Update**: Updating `bio` or `elo` along with an undeclared field `hacked: true`.
6. **Immutable `ownerId` / `createdAt` Mutation**: Modifying `ownerId`, `username`, or `createdAt` during an update.
7. **Client Timestamp Forgery**: Supplying a forged past/future timestamp instead of `request.time`.
8. **Oversized String DoW Attack**: Sending a 5,000-character `displayName` (`> 40`) or `bio` (`> 160`).
9. **Invalid Enum Value**: Setting `region: 'MARS'`, `mapBiome: 'lava'`, or `presenceStatus: 'godmode'`.
10. **Out-of-Bounds Numeric State**: Setting `elo: -500`, `elo: 999999`, or `wins > matchesPlayed`.
11. **Self-Friend / Forged Request**: Creating `/friend_requests/fr_1` with `senderId == receiverId` or `status: 'accepted'` directly.
12. **Cross-User Social Read / Match Mutation**: Reading another pair's `/friendships/{id}`, reading another player's `/match_records/{id}`, or updating an immutable `/match_records/{id}`.
