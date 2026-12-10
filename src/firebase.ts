import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

let authInstance: Auth | null = null;
let fbPromise: Promise<{ db: Firestore | null; auth: Auth | null }> | null = null;

// Lazy: SDK is only fetched/initialised on first use (also called to prefetch when the login modal opens).
export function loadFirebase() {
  fbPromise ??= (async () => {
    const [{ initializeApp }, { getAuth }, { getFirestore }] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]);
    let db: Firestore | null = null;
    try {
      const app = initializeApp(firebaseConfig);
      db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
      try {
        authInstance = getAuth(app);
      } catch (err) {
        console.warn('Firebase Auth initialization skipped in restricted iframe context:', err);
      }
    } catch (err) {
      console.warn('Firebase Firestore initialization skipped in restricted context:', err);
    }
    return { db, auth: authInstance };
  })();
  return fbPromise;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: authInstance?.currentUser?.uid,
      emailVerified: authInstance?.currentUser?.emailVerified,
      isAnonymous: authInstance?.currentUser?.isAnonymous,
      tenantId: authInstance?.currentUser?.tenantId,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function syncAuthenticatedPlayerAccountToFirestore(account: {
  username: string;
  displayName: string;
  avatar: string;
  region: 'VN' | 'SEA' | 'GLOBAL';
  elo: number;
  matchesPlayed: number;
  wins: number;
  bio?: string;
  presenceStatus?: 'online' | 'in_lobby' | 'in_match' | 'offline';
  mapBiome?:
    | 'forest'
    | 'frostpeak'
    | 'autumn'
    | 'cau_vang'
    | 'ha_long'
    | 'son_doong'
    | 'hoi_an';
  avatarHat?: 'none' | 'witch' | 'crown' | 'knight' | 'straw' | 'antlers' | 'pirate';
  cloakColor?: number;
}) {
  const { db: dbInstance, auth: authInstance } = await loadFirebase();
  if (!dbInstance || !authInstance?.currentUser?.uid || !authInstance?.currentUser?.emailVerified) {
    return;
  }
  const { doc, getDoc, setDoc, serverTimestamp } = await import('firebase/firestore');
  const uid = authInstance.currentUser.uid;
  const sanitizedUsername = account.username
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);
  const path = `player_accounts/${uid}`;
  try {
    const accountRef = doc(dbInstance, 'player_accounts', uid);
    const existingSnap = await getDoc(accountRef);
    const existingData = existingSnap.exists() ? existingSnap.data() : null;
    const defaultUsername =
      sanitizedUsername.length >= 3 ? sanitizedUsername : `usr_${uid.slice(0, 8)}`;

    const safeMatchesPlayed = Math.max(0, Math.min(100000, Math.round(account.matchesPlayed)));
    const safeWins = Math.max(0, Math.min(safeMatchesPlayed, Math.round(account.wins)));

    const payload: Record<string, unknown> = {
      ownerId: uid,
      username:
        existingData && typeof existingData.username === 'string'
          ? existingData.username
          : defaultUsername,
      displayName: account.displayName.slice(0, 40),
      avatar: account.avatar.slice(0, 16),
      region: account.region,
      elo: Math.max(0, Math.min(10000, Math.round(account.elo))),
      matchesPlayed: safeMatchesPlayed,
      wins: safeWins,
      schemaVersion: 2,
      createdAt:
        existingData && existingData.createdAt ? existingData.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (typeof account.bio === 'string') {
      payload.bio = account.bio.trim().slice(0, 160);
    }
    if (account.presenceStatus) {
      payload.presenceStatus = account.presenceStatus;
    }
    if (account.mapBiome) {
      payload.mapBiome = account.mapBiome;
    }
    if (account.avatarHat) {
      payload.avatarHat = account.avatarHat;
    }
    if (
      typeof account.cloakColor === 'number' &&
      Number.isFinite(account.cloakColor) &&
      account.cloakColor >= 0 &&
      account.cloakColor <= 0xffffff
    ) {
      payload.cloakColor = Math.round(account.cloakColor);
    }

    await setDoc(accountRef, payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function signInWithGoogleFirebase(): Promise<{
  uid: string;
  displayName: string;
  username: string;
  email: string;
  avatar: string;
  region: 'VN' | 'SEA' | 'GLOBAL';
  elo: number;
  matchesPlayed: number;
  wins: number;
}> {
  const { db: dbInstance, auth: authInstance } = await loadFirebase();
  if (!authInstance) {
    throw new Error('Firebase Auth không khả dụng trong môi trường hiện tại.');
  }
  const [{ GoogleAuthProvider, signInWithPopup }, { doc, getDoc }] = await Promise.all([
    import('firebase/auth'),
    import('firebase/firestore'),
  ]);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(authInstance, provider);
  const user = cred.user;
  const uid = user.uid;
  const email = user.email || '';
  const baseHandle = (email.split('@')[0] || `player_${uid.slice(0, 6)}`)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 28);
  const username = baseHandle.length >= 3 ? baseHandle : `usr_${uid.slice(0, 8)}`;

  let profile = {
    uid,
    displayName: (user.displayName || username).slice(0, 40),
    username,
    email,
    avatar: '🐺',
    region: 'VN' as 'VN' | 'SEA' | 'GLOBAL',
    elo: 1620,
    matchesPlayed: 0,
    wins: 0,
  };

  if (dbInstance) {
    try {
      const accountRef = doc(dbInstance, 'player_accounts', uid);
      const snap = await getDoc(accountRef);
      if (snap.exists()) {
        const data = snap.data();
        profile = {
          ...profile,
          username: typeof data.username === 'string' ? data.username : profile.username,
          displayName: typeof data.displayName === 'string' ? data.displayName : profile.displayName,
          avatar: typeof data.avatar === 'string' ? data.avatar : profile.avatar,
          region:
            data.region === 'SEA' || data.region === 'GLOBAL' || data.region === 'VN'
              ? data.region
              : 'VN',
          elo: typeof data.elo === 'number' ? data.elo : 1620,
          matchesPlayed: typeof data.matchesPlayed === 'number' ? data.matchesPlayed : 0,
          wins: typeof data.wins === 'number' ? data.wins : 0,
        };
      } else if (user.emailVerified) {
        await syncAuthenticatedPlayerAccountToFirestore(profile);
      }
    } catch {
      // keep authenticated Google profile even if Firestore read is temporarily unavailable
    }
  }

  return profile;
}

export async function signOutFirebase(): Promise<void> {
  try {
    const { auth: authInstance } = await loadFirebase();
    if (!authInstance) return;
    const { signOut } = await import('firebase/auth');
    await signOut(authInstance);
  } catch {
    // ignore sign-out error
  }
}

