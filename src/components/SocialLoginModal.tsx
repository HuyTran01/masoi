import React, { useState, useEffect, useRef } from 'react';
import { AlertCircle, ChevronRight, Eye, EyeOff, LogOut } from 'lucide-react';
import { Language } from '../types/game';
import { sound } from '../utils/sound';
import { UI_TEXT } from '../utils/i18n';
import { Tabs } from './menu/Tabs';
import { Button } from './ui/Button';
import { Sheet } from './ui/Sheet';

import { GOOGLE_CLIENT_ID } from '../config/google';
import { loadAgrouAvatarConfig } from '../game/agrouMechanics';
import { changedFields, passwordChange, UNAUTHORIZED_EVENT } from '../utils/account';
import { forgetGuestIdentity, markGuestsClaimed, rememberedGuestId } from '../utils/guestIdentity';
import { rollVillageName } from '../game/villageNames';
import { RollNameButton } from './RollNameButton';

interface GoogleIdApi {
  accounts: {
    id: {
      initialize(opts: { client_id: string; callback: (r: { credential?: string }) => void }): void;
      renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleIdApi;
  }
}

export type AuthProviderId = 'account' | 'guest' | 'google' | 'facebook';

export interface UserProfileData {
  id: string;
  name: string;
  avatar: string;
  elo: number;
  provider?: AuthProviderId;
  handle?: string;
  region?: string;
  matchesPlayed?: number;
  wins?: number;
}

export interface PublicDatabaseAccount {
  id: string;
  username: string;
  displayName: string;
  avatar: string;
  region: 'VN' | 'SEA' | 'GLOBAL';
  elo: number;
  matchesPlayed: number;
  wins: number;
  updatedAt: number;
}

export type AccountModalTab = 'login' | 'register' | 'profile';

interface SocialLoginModalProps {
  currentUser: UserProfileData;
  authToken?: string | null;
  initialTab?: AccountModalTab | null;
  onSaveProfile: (
    profile: {
      id?: string;
      name: string;
      avatar: string;
      provider: AuthProviderId;
      handle: string;
      region?: string;
      elo?: number;
      matchesPlayed?: number;
      wins?: number;
    },
    token?: string | null
  ) => void;
  lang: Language;
  onClose: () => void;
}

const AVATAR_OPTIONS = ['🐺', '🔮', '🛡️', '🧪', '🎯', '💘', '🎭', '👑', '🔥', '🧑‍🌾', '🗡️', '🌓'];

const ACCOUNT_I18N: Record<
  Language,
  {
    modalTitle: string;
    loggedInBadge: (username: string) => string;
    guestBadge: string;
    tabLogin: string;
    tabRegister: string;
    tabProfile: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    confirmPasswordLabel: string;
    confirmPasswordPlaceholder: string;
    displayNameLabel: string;
    displayNamePlaceholder: string;
    regionLabel: string;
    avatarLabel: string;
    loginSubmitBtn: string;
    registerSubmitBtn: string;
    saveProfileBtn: string;
    signOutBtn: string;
    signOutEverywhere: string;
    submittingText: string;
    errInvalidUsername: string;
    errInvalidPassword: string;
    errPasswordMismatch: string;
    errInvalidDisplayName: string;
    errNetwork: string;
    errSessionExpired: string;
    forgot: string;
    currentPasswordLabel: string;
    newPasswordLabel: string;
    changePassword: string;
    passwordChanged: string;
    mustChange: string;
    setPasswordBtn: string;
  }
> = {
  vi: {
    modalTitle: 'Tài khoản',
    loggedInBadge: (u) => `@${u}`,
    guestBadge: 'Đang chơi chế độ Khách',
    tabLogin: 'Đăng nhập',
    tabRegister: 'Đăng ký',
    tabProfile: 'Hồ sơ',
    usernameLabel: 'Tên tài khoản',
    usernamePlaceholder: 'Tên đăng nhập (3–32 ký tự)',
    passwordLabel: 'Mật khẩu',
    passwordPlaceholder: 'Mật khẩu (từ 6 ký tự)',
    confirmPasswordLabel: 'Nhập lại mật khẩu',
    confirmPasswordPlaceholder: 'Xác nhận lại mật khẩu',
    displayNameLabel: 'Tên hiển thị',
    displayNamePlaceholder: 'VD: Huy Nguyễn, Thợ Săn Đêm...',
    regionLabel: 'Máy chủ khu vực',
    avatarLabel: 'Biểu tượng đại diện',
    loginSubmitBtn: 'Đăng Nhập',
    registerSubmitBtn: 'Tạo Tài Khoản',
    saveProfileBtn: 'Lưu Hồ Sơ',
    signOutBtn: 'Đăng Xuất',
    signOutEverywhere: 'Đăng xuất mọi thiết bị',
    submittingText: 'Đang xác thực...',
    errInvalidUsername: 'Tên tài khoản phải từ 3–32 ký tự (chữ cái, số, _, ., - hoặc @).',
    errInvalidPassword: 'Mật khẩu phải có tối thiểu 6 ký tự.',
    errPasswordMismatch: 'Mật khẩu xác nhận không khớp.',
    errInvalidDisplayName: 'Tên hiển thị phải từ 2–40 ký tự.',
    errNetwork: 'Không thể kết nối máy chủ. Vui lòng thử lại sau.',
    errSessionExpired: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để lưu thay đổi.',
    forgot: 'Quên mật khẩu? Nhắn chủ trò chơi.',
    currentPasswordLabel: 'Mật khẩu hiện tại',
    newPasswordLabel: 'Mật khẩu mới',
    changePassword: 'Đổi mật khẩu',
    passwordChanged: 'Đã đổi. Máy khác đã đăng xuất.',
    mustChange: 'Đặt mật khẩu mới để vào.',
    setPasswordBtn: 'Lưu & Vào',
  },
  en: {
    modalTitle: 'Account',
    loggedInBadge: (u) => `@${u}`,
    guestBadge: 'Playing as Guest',
    tabLogin: 'Sign In',
    tabRegister: 'Register',
    tabProfile: 'Profile',
    usernameLabel: 'Username',
    usernamePlaceholder: 'Username (3–32 chars)',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Password (6+ chars)',
    confirmPasswordLabel: 'Confirm password',
    confirmPasswordPlaceholder: 'Re-enter your password',
    displayNameLabel: 'Display name',
    displayNamePlaceholder: 'e.g. Night Hunter',
    regionLabel: 'Server Region',
    avatarLabel: 'Avatar Emblem',
    loginSubmitBtn: 'Sign In',
    registerSubmitBtn: 'Create Account',
    saveProfileBtn: 'Save Profile',
    signOutBtn: 'Sign Out',
    signOutEverywhere: 'Sign out everywhere',
    submittingText: 'Verifying...',
    errInvalidUsername: 'Username must be 3–32 characters (letters, numbers, _, ., - or @).',
    errInvalidPassword: 'Password must be at least 6 characters.',
    errPasswordMismatch: 'Confirmation password does not match.',
    errInvalidDisplayName: 'Display name must be 2–40 characters.',
    errNetwork: 'Unable to reach server. Please try again.',
    errSessionExpired: 'Your session expired. Please sign in again to save changes.',
    forgot: 'Forgot it? Message the game owner.',
    currentPasswordLabel: 'Current password',
    newPasswordLabel: 'New password',
    changePassword: 'Change password',
    passwordChanged: 'Changed. Other devices are signed out.',
    mustChange: 'Set a new password to get in.',
    setPasswordBtn: 'Save & sign in',
  },
};

/** The server writes its errors in Vietnamese; English has its own words for the ones a player must understand. */
export function authErrorText(
  data: { code?: string; error?: string; retryAfterSec?: number; otherDevice?: boolean } | null,
  lang: Language,
  fallback: string
): string {
  if (lang === 'vi') return data?.error || fallback;
  if (data?.code === 'TOO_MANY_ATTEMPTS') {
    const other = data.otherDevice ? ', or use a device that has signed in before' : '';
    return `Too many wrong tries. Try again in ${Math.ceil((data.retryAfterSec ?? 60) / 60)} min${other}.`;
  }
  return ENGLISH_AUTH_ERRORS[data?.code ?? ''] ?? fallback;
}

const ENGLISH_AUTH_ERRORS: Record<string, string> = {
  WEAK_PASSWORD: 'That password is too easy to guess or contains your username. Choose another.',
  INVALID_CREDENTIALS: 'Wrong username or password.',
  ACCOUNT_LOCKED: 'This account is locked.',
  GAME_CLOSED: 'The game is closed for now. Playing against bots still works.',
  TOO_MANY_ACCOUNTS: 'Too many new accounts from this network today. You can still play as a guest.',
  USERNAME_TAKEN: 'That username is taken. Choose another, or sign in.',
  INVALID_DISPLAY_NAME: 'The display name needs 2–40 characters and cannot pose as the Game Master or the system.',
  CODE_EXPIRED: 'That one-time code has expired. Ask the game’s owner for a new one.',
  RATE_LIMITED: 'Too many requests. Wait a minute and try again.',
  QUOTA_EXCEEDED: 'The server has reached today’s limit. Please try again tomorrow.',
  BUSY: 'The server is busy. Try again in a few minutes.',
};

export const SocialLoginModal: React.FC<SocialLoginModalProps> = ({
  currentUser,
  authToken = null,
  initialTab = null,
  onSaveProfile,
  lang,
  onClose,
}) => {
  const st = ACCOUNT_I18N[lang] || ACCOUNT_I18N.vi;
  const isLoggedInAccount = Boolean(
    currentUser.provider && currentUser.provider !== 'guest' && currentUser.handle
  );

  const [activeTab, setActiveTab] = useState<AccountModalTab>(() => {
    if (isLoggedInAccount) return 'profile';
    if (initialTab) return initialTab;
    return 'login';
  });

  const [username, setUsername] = useState<string>(() =>
    currentUser.handle && currentUser.handle !== 'guest' ? currentUser.handle : ''
  );
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState<string>(
    () => currentUser.name || rollVillageName()
  );
  const [selectedAvatar, setSelectedAvatar] = useState<string>(currentUser.avatar || '🐺');
  const [region, setRegion] = useState<'VN' | 'SEA' | 'GLOBAL'>(
    (currentUser.region as 'VN' | 'SEA' | 'GLOBAL') || 'VN'
  );
  const [opened] = useState(() => ({ displayName, avatar: selectedAvatar, region }));
  const [validationError, setValidationError] = useState<string>('');
  // Signing in with the owner's one-time code asks for a new password first.
  const [mustChange, setMustChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  /** `at`: the box the complaint is about; without it the note sits under the new password. */
  const [passwordNote, setPasswordNote] = useState<{ ok: boolean; text: string; at?: 'current' } | null>(null);
  // Open, this section owns the sheet: the footer drops "Save profile", and its own button is scrolled into sight.
  const [passwordOpen, setPasswordOpen] = useState(false);
  const passwordFormRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (passwordOpen) passwordFormRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [passwordOpen, passwordNote]);
  const [changing, setChanging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleSwitchTab = (next: AccountModalTab) => {
    setActiveTab(next);
    setPassword('');
    setConfirmPassword('');
    setValidationError('');
    setMustChange(false);
    setNewPassword('');
  };

  useEffect(() => {
    if (isLoggedInAccount && activeTab !== 'profile') {
      setActiveTab('profile');
    }
  }, [isLoggedInAccount, activeTab]);

  useEffect(() => {
    setValidationError('');
  }, [activeTab, username, password, confirmPassword, displayName]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onClose]);

  const serverError = (data: Parameters<typeof authErrorText>[0], fallback: string) => authErrorText(data, lang, fallback);

  const handleLoginSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUser = username.trim().toLowerCase();
    if (cleanUser.length < 3 || cleanUser.length > 32) {
      setValidationError(st.errInvalidUsername);
      return;
    }
    if (!password || password.length < 6) {
      setValidationError(st.errInvalidPassword);
      return;
    }

    if (mustChange && newPassword.length < 6) {
      setValidationError(st.errInvalidPassword);
      return;
    }

    sound.playCardFlip();
    setIsSubmitting(true);
    setValidationError('');

    try {
      const res = await fetch('/api/accounts/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password, ...(mustChange ? { newPassword } : {}) }),
      });
      const data = await res.json();
      if (data?.code === 'PASSWORD_CHANGE_REQUIRED') {
        setMustChange(true);
        setIsSubmitting(false);
        return;
      }
      if (!res.ok || !data?.ok || !data?.token) {
        setValidationError(serverError(data, st.errInvalidPassword));
        setIsSubmitting(false);
        return;
      }

      const acc: PublicDatabaseAccount = data.account;
      sound.playCardFlip();
      onSaveProfile(
        {
          id: acc.id,
          name: acc.displayName,
          avatar: acc.avatar,
          provider: 'account',
          handle: acc.username,
          region: acc.region,
          elo: acc.elo,
          matchesPlayed: acc.matchesPlayed,
          wins: acc.wins,
        },
        String(data.token)
      );
      setIsSubmitting(false);
      onClose();
    } catch {
      setValidationError(st.errNetwork);
      setIsSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changing) return;
    if (newPassword.length < 6) {
      setPasswordNote({ ok: false, text: st.errInvalidPassword });
      return;
    }
    setChanging(true);
    setPasswordNote(null);
    // The old token dies as the server saves: a request still carrying it must not sign this device out.
    passwordChange.busy = true;
    try {
      const res = await fetch('/api/accounts/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (data?.code === 'SESSION_CLOSED') {
        // Too many wrong ones: the server has ended the session, so this device goes the way every other one does.
        passwordChange.busy = false;
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: authToken }));
        onClose();
        return;
      }
      if (!res.ok || !data?.ok || !data?.token) {
        const english = data?.code === 'WRONG_PASSWORD' ? 'Current password is wrong.' : data?.code === 'SAME_PASSWORD' ? 'The new password must differ from the old one.' : st.errNetwork;
        setPasswordNote({ ok: false, text: serverError(data, english), ...(data?.code === 'WRONG_PASSWORD' ? { at: 'current' as const } : {}) });
        return;
      }
      const { id, name, avatar, provider = 'account', handle = '', region, elo, matchesPlayed, wins } = currentUser;
      onSaveProfile({ id, name, avatar, provider, handle, region, elo, matchesPlayed, wins }, String(data.token));
      setCurrentPassword('');
      setNewPassword('');
      setPasswordNote({ ok: true, text: st.passwordChanged });
    } catch {
      setPasswordNote({ ok: false, text: st.errNetwork });
    } finally {
      passwordChange.busy = false;
      setChanging(false);
    }
  };

  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const [googleReady, setGoogleReady] = useState(false);

  const handleGoogleCredential = async (credential?: string) => {
    if (!credential) return;
    setIsSubmitting(true);
    setValidationError('');
    try {
      const lastGuestId = rememberedGuestId();
      const res = await fetch('/api/accounts/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential, guestId: currentUser.id, lastGuestId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.token) {
        setValidationError(serverError(data, st.errNetwork));
        setIsSubmitting(false);
        return;
      }
      if (data.claimedGuest) {
        markGuestsClaimed(currentUser.id, data.claimedLastGuest ? lastGuestId : undefined);
        forgetGuestIdentity(data.claimedLastGuest);
      }
      const acc: PublicDatabaseAccount = data.account;
      sound.playCardFlip();
      onSaveProfile(
        {
          id: acc.id,
          name: acc.displayName,
          avatar: acc.avatar,
          provider: 'google',
          handle: acc.username,
          region: acc.region,
          elo: acc.elo,
          matchesPlayed: acc.matchesPlayed,
          wins: acc.wins,
        },
        String(data.token)
      );
      setIsSubmitting(false);
      onClose();
    } catch {
      setValidationError(st.errNetwork);
      setIsSubmitting(false);
    }
  };
  const googleCallbackRef = useRef(handleGoogleCredential);
  googleCallbackRef.current = handleGoogleCredential;

  // Google Identity Services button (login tab only). If the script cannot load, the button simply stays hidden.
  useEffect(() => {
    if (activeTab !== 'login') return;
    const render = () => {
      const gid = window.google?.accounts?.id;
      if (!gid || !googleBtnRef.current) return;
      gid.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => void googleCallbackRef.current(r.credential) });
      gid.renderButton(googleBtnRef.current, { theme: 'filled_black', size: 'large', text: 'signin_with', locale: lang });
      setGoogleReady(true);
    };
    // a script loaded for the other language is replaced
    const loaded = document.querySelector<HTMLScriptElement>('script[data-gsi-client]');
    if (loaded && !loaded.src.includes(`hl=${lang}`)) {
      loaded.remove();
      delete window.google;
    }
    if (window.google?.accounts?.id) {
      render();
      return;
    }
    let script = document.querySelector<HTMLScriptElement>('script[data-gsi-client]');
    if (!script) {
      script = document.createElement('script');
      // `hl` follows the game's language; without it the button speaks the browser's.
      script.src = `https://accounts.google.com/gsi/client?hl=${lang}`;
      script.async = true;
      script.dataset.gsiClient = '1';
      document.head.appendChild(script);
    }
    script.addEventListener('load', render);
    return () => script?.removeEventListener('load', render);
  }, [activeTab, lang]);

  const handleRegisterSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUser = username.trim().toLowerCase();
    const cleanName = displayName.trim();

    if (
      cleanUser.length < 3 ||
      cleanUser.length > 32 ||
      !/^[a-z0-9_.\-@]+$/.test(cleanUser)
    ) {
      setValidationError(st.errInvalidUsername);
      return;
    }
    if (!password || password.length < 6) {
      setValidationError(st.errInvalidPassword);
      return;
    }
    if (confirmPassword !== password) {
      setValidationError(st.errPasswordMismatch);
      return;
    }
    if (cleanName.length < 2 || cleanName.length > 40) {
      setValidationError(st.errInvalidDisplayName);
      return;
    }

    sound.playCardFlip();
    setIsSubmitting(true);
    setValidationError('');

    try {
      const lastGuestId = rememberedGuestId();
      const res = await fetch('/api/accounts/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUser,
          password,
          displayName: cleanName,
          avatar: selectedAvatar,
          region,
          avatarConfig: loadAgrouAvatarConfig(),
          // The server moves this guest's friends and Online results over if the browser holds its cookie.
          guestId: currentUser.id,
          lastGuestId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.token) {
        setValidationError(serverError(data, st.errInvalidUsername));
        setIsSubmitting(false);
        return;
      }
      if (data.claimedGuest) {
        markGuestsClaimed(currentUser.id, data.claimedLastGuest ? lastGuestId : undefined);
        forgetGuestIdentity(data.claimedLastGuest);
      }

      const acc: PublicDatabaseAccount = data.account;
      sound.playCardFlip();
      onSaveProfile(
        {
          id: acc.id,
          name: acc.displayName,
          avatar: acc.avatar,
          provider: 'account',
          handle: acc.username,
          region: acc.region,
          elo: acc.elo,
          matchesPlayed: acc.matchesPlayed,
          wins: acc.wins,
        },
        String(data.token)
      );
      setIsSubmitting(false);
      onClose();
    } catch {
      setValidationError(st.errNetwork);
      setIsSubmitting(false);
    }
  };

  const handleUpdateProfileSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanName = displayName.trim();
    if (cleanName.length < 2 || cleanName.length > 40) {
      setValidationError(st.errInvalidDisplayName);
      return;
    }

    sound.playCardFlip();
    setIsSubmitting(true);
    setValidationError('');

    let savedAccountId = currentUser.id;
    let saved = { name: cleanName, avatar: selectedAvatar, region };
    if (currentUser.provider && currentUser.provider !== 'guest' && currentUser.handle) {
      if (!authToken) {
        setValidationError(st.errSessionExpired);
        setIsSubmitting(false);
        return;
      }
      try {
        const res = await fetch('/api/accounts/update', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            username: currentUser.handle,
            ...changedFields(opened, { displayName: cleanName, avatar: selectedAvatar, region }),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          setValidationError(serverError(data, res.status === 401 ? st.errSessionExpired : st.errNetwork));
          setIsSubmitting(false);
          return;
        }
        if (data.account?.id) {
          savedAccountId = String(data.account.id);
          // What the account holds now, which another device may have set.
          saved = { name: data.account.displayName, avatar: data.account.avatar, region: data.account.region || region };
        }
      } catch {
        setValidationError(st.errNetwork);
        setIsSubmitting(false);
        return;
      }
    }

    sound.playCardFlip();
    // No token handed back: saving a profile must not rewrite the sign-in another tab may have changed meanwhile.
    onSaveProfile(
      {
        id: savedAccountId,
        ...saved,
        provider: currentUser.provider || 'guest',
        handle: currentUser.handle || 'guest',
        elo: currentUser.elo,
        matchesPlayed: currentUser.matchesPlayed,
        wins: currentUser.wins,
      }
    );
    setIsSubmitting(false);
    onClose();
  };

  /** For a lost or shared device: the server refuses every session of this account, this one included. */
  const handleSignOutEverywhere = async () => {
    setValidationError('');
    // Our own token dies on the way: a request still carrying it must not put up a "session over" notice.
    passwordChange.busy = true;
    try {
      const res = await fetch('/api/accounts/logout-all', { method: 'POST', headers: { Authorization: `Bearer ${authToken}` } });
      if (!res.ok) throw new Error(String(res.status));
      await handleSignOut();
    } catch {
      setValidationError(st.errNetwork);
    } finally {
      passwordChange.busy = false;
    }
  };

  const handleSignOut = async () => {
    sound.playCardFlip();
    onSaveProfile(
      {
        name: rollVillageName(),
        avatar: '🐺',
        provider: 'guest',
        handle: '',
        region: 'VN',
        elo: 1620,
        matchesPlayed: 0,
        wins: 0,
      },
      null
    );
    onClose();
  };

  const field = (label: string, testId: string | undefined, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, end?: React.ReactNode) => (
    <label className="block">
      <span className="block text-body font-bold mb-1">{label}</span>
      <span className="relative block">
        <input
          type="text"
          data-testid={testId}
          value={value}
          onChange={(e) => set(e.target.value)}
          {...extra}
          className={`w-full h-12 px-3 bg-bg border-2 border-fg-muted rounded-cut text-base text-fg placeholder:text-fg-muted aria-[invalid=true]:border-danger ${end || extra.autoComplete?.endsWith('password') ? 'pr-12' : ''}`}
        />
        {end}
        {extra.autoComplete?.endsWith('password') && (
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-0 top-0 w-12 h-12 grid place-items-center text-fg-muted cursor-pointer"
            aria-label={lang === 'vi' ? 'Hiện/ẩn mật khẩu' : 'Toggle password visibility'}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff className="w-5 h-5" aria-hidden /> : <Eye className="w-5 h-5" aria-hidden />}
          </button>
        )}
      </span>
    </label>
  );
  const passwordType = showPassword ? 'text' : 'password';

  const avatarPicker = (
    <details>
      <summary className="min-h-[44px] flex items-center gap-1 text-body font-bold cursor-pointer">
        <ChevronRight className="w-5 h-5 [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
        {st.avatarLabel}: {selectedAvatar}
      </summary>
      <div className="grid grid-cols-6 gap-1.5 p-0.5">
        {AVATAR_OPTIONS.map((av) => (
          <button
            key={av}
            type="button"
            aria-pressed={selectedAvatar === av}
            onClick={() => setSelectedAvatar(av)}
            className={`h-11 rounded-cut border-2 text-lead cursor-pointer ${selectedAvatar === av ? 'border-accent bg-surface-2' : 'border-edge'}`}
          >
            {av}
          </button>
        ))}
      </div>
    </details>
  );

  const passwordNoteLine = passwordNote && (
    <p role={passwordNote.ok ? 'status' : 'alert'} data-testid="password-note" className={`text-body font-bold ${passwordNote.ok ? 'text-calm' : 'text-danger'}`}>
      {passwordNote.text}
    </p>
  );

  const submitLabel = { login: mustChange ? st.setPasswordBtn : st.loginSubmitBtn, register: st.registerSubmitBtn, profile: st.saveProfileBtn }[activeTab];
  const submitTestId = { login: 'login-submit-btn', register: 'register-submit-btn', profile: 'profile-save-btn' }[activeTab];

  return (
    <Sheet
      title={st.modalTitle}
      closeLabel={lang === 'vi' ? 'Đóng' : 'Close'}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      data-testid="account-auth-modal"
      footer={
        <div className="flex items-center gap-2">
          {activeTab === 'profile' && isLoggedInAccount && (
            <Button onClick={handleSignOut}>
              <LogOut className="w-5 h-5" strokeWidth={2.5} aria-hidden />
              {st.signOutBtn}
            </Button>
          )}
          {!(passwordOpen && isLoggedInAccount && activeTab === 'profile') && (
            <Button variant="primary" data-cta type="submit" form="account-form" busy={isSubmitting} data-testid={submitTestId} className="flex-1 whitespace-nowrap [@media(max-height:500px)]:!min-h-[48px] [@media(max-height:500px)]:!px-2">
              {isSubmitting ? st.submittingText : submitLabel}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-3">
        {isLoggedInAccount && currentUser.handle ? (
          <p className="text-caption text-calm">{st.loggedInBadge(currentUser.handle)}</p>
        ) : (
          <Tabs
            label={st.modalTitle}
            tabs={[
              ['login', st.tabLogin, 'account-tab-login'],
              ['register', st.tabRegister, 'account-tab-register'],
              ['profile', st.tabProfile, 'account-tab-profile'],
            ]}
            active={activeTab}
            onSelect={handleSwitchTab}
          />
        )}

        {validationError && (
          <p role="alert" data-testid="account-error-banner" className="flex items-start gap-2 border-2 border-danger rounded-cut px-3 py-2 text-body font-bold text-danger">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden />
            {validationError}
          </p>
        )}

        {activeTab === 'login' && (
          <form id="account-form" onSubmit={handleLoginSubmit} className="space-y-3">
            {field(st.usernameLabel, 'login-username-input', username, setUsername, { autoComplete: 'username' })}
            {field(st.passwordLabel, 'login-password-input', password, setPassword, { type: passwordType, autoComplete: 'current-password' })}
            {mustChange && (
              <>
                <p role="status" data-testid="login-must-change" className="text-body font-bold text-accent">{st.mustChange}</p>
                {field(st.newPasswordLabel, 'login-newpassword-input', newPassword, setNewPassword, { type: passwordType, autoComplete: 'new-password', placeholder: st.passwordPlaceholder, autoFocus: true })}
              </>
            )}
            {!mustChange && <p className="text-caption text-fg-muted">{st.forgot}</p>}
            <div className={googleReady && !mustChange ? 'space-y-2' : 'hidden'}>
              <div className="text-center text-caption text-fg-muted">{lang === 'vi' ? 'hoặc' : 'or'}</div>
              <div ref={googleBtnRef} data-testid="google-signin-btn" className="flex justify-center min-h-[44px]" />
            </div>
          </form>
        )}

        {activeTab === 'register' && (
          <form id="account-form" onSubmit={handleRegisterSubmit} className="space-y-3">
            {field(st.usernameLabel, 'register-username-input', username, setUsername, { autoComplete: 'username', placeholder: st.usernamePlaceholder })}
            {field(st.displayNameLabel, 'register-displayname-input', displayName, setDisplayName, { placeholder: st.displayNamePlaceholder })}
            {field(st.passwordLabel, 'register-password-input', password, setPassword, { type: passwordType, autoComplete: 'new-password', placeholder: st.passwordPlaceholder })}
            {field(st.confirmPasswordLabel, 'register-confirm-input', confirmPassword, setConfirmPassword, { type: passwordType, autoComplete: 'new-password', placeholder: st.confirmPasswordPlaceholder })}
            {avatarPicker}
          </form>
        )}

        {activeTab === 'profile' && (
          <form id="account-form" onSubmit={handleUpdateProfileSubmit} className="space-y-3">
            <dl className="grid grid-cols-3 text-center">
              {(
                [
                  ['ELO', currentUser.elo],
                  [lang === 'vi' ? 'Số trận' : 'Matches', currentUser.matchesPlayed || 0],
                  [lang === 'vi' ? 'Thắng' : 'Wins', currentUser.wins || 0],
                ] as const
              ).map(([name, value]) => (
                <div key={name}>
                  <dt className="text-caption text-fg-muted">{name}</dt>
                  <dd className="font-title text-name text-accent">{value}</dd>
                </div>
              ))}
            </dl>
            {field(st.displayNameLabel, 'profile-name-input', displayName, setDisplayName, {}, isLoggedInAccount ? undefined : (
              <RollNameButton lang={lang} onRoll={() => setDisplayName(rollVillageName([displayName]))} />
            ))}
            <div>
              <span className="block text-body font-bold mb-1">{st.regionLabel}</span>
              <div className="grid grid-cols-3 gap-2">
                {(['VN', 'SEA', 'GLOBAL'] as const).map((r) => (
                  <Button key={r} aria-pressed={region === r} onClick={() => setRegion(r)} className="!px-1">
                    {r}
                  </Button>
                ))}
              </div>
            </div>
            {avatarPicker}
          </form>
        )}

        {/* Google sign-in has no password here (their usernames are g_…). Its own form: Enter must not save the profile. */}
        {activeTab === 'profile' && isLoggedInAccount && !currentUser.handle?.startsWith('g_') && (
          <details data-testid="password-section" open={passwordOpen} onToggle={(e) => setPasswordOpen(e.currentTarget.open)}>
            <summary className="min-h-[44px] flex items-center gap-1 text-body font-bold cursor-pointer">
              <ChevronRight className="w-5 h-5 [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
              {st.changePassword}
            </summary>
            <form ref={passwordFormRef} onSubmit={handleChangePassword} className="space-y-3 p-0.5">
              {field(st.currentPasswordLabel, 'password-current-input', currentPassword, setCurrentPassword, { type: passwordType, autoComplete: 'current-password', 'aria-invalid': passwordNote?.at === 'current' })}
              {passwordNote?.at === 'current' && passwordNoteLine}
              {field(st.newPasswordLabel, 'password-new-input', newPassword, setNewPassword, { type: passwordType, autoComplete: 'new-password', placeholder: st.passwordPlaceholder, 'aria-invalid': passwordNote?.ok === false && !passwordNote.at })}
              {!passwordNote?.at && passwordNoteLine}
              <Button type="submit" busy={changing} data-testid="password-change-btn" className="w-full scroll-mb-4">
                {st.changePassword}
              </Button>
            </form>
          </details>
        )}

        {activeTab === 'profile' && isLoggedInAccount && (
          <Button variant="ghost" onClick={() => void handleSignOutEverywhere()} data-testid="sign-out-everywhere-btn" className="w-full">
            {st.signOutEverywhere}
          </Button>
        )}

      </div>
    </Sheet>
  );
};
