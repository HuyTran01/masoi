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
import { forgetGuestIdentity, markGuestsClaimed, rememberedGuestId } from '../utils/guestIdentity';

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
    submittingText: string;
    syncNotice: string;
    errInvalidUsername: string;
    errInvalidPassword: string;
    errPasswordMismatch: string;
    errInvalidDisplayName: string;
    errNetwork: string;
    errSessionExpired: string;
  }
> = {
  vi: {
    modalTitle: 'Tài khoản',
    loggedInBadge: (u) => `Đã đăng nhập · @${u}`,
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
    submittingText: 'Đang xác thực...',
    syncNotice: 'Điểm ELO, lịch sử chiến thắng và biểu tượng 3D được lưu an toàn theo tài khoản của bạn.',
    errInvalidUsername: 'Tên tài khoản phải từ 3–32 ký tự (chữ cái, số, _, ., - hoặc @).',
    errInvalidPassword: 'Mật khẩu phải có tối thiểu 6 ký tự.',
    errPasswordMismatch: 'Mật khẩu xác nhận không khớp.',
    errInvalidDisplayName: 'Tên hiển thị phải từ 2–40 ký tự.',
    errNetwork: 'Không thể kết nối máy chủ. Vui lòng thử lại sau.',
    errSessionExpired: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để lưu thay đổi.',
  },
  en: {
    modalTitle: 'Account',
    loggedInBadge: (u) => `Signed in · @${u}`,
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
    submittingText: 'Verifying...',
    syncNotice: 'Your ELO rating, match wins, and 3D emblem stay safely linked to your account.',
    errInvalidUsername: 'Username must be 3–32 characters (letters, numbers, _, ., - or @).',
    errInvalidPassword: 'Password must be at least 6 characters.',
    errPasswordMismatch: 'Confirmation password does not match.',
    errInvalidDisplayName: 'Display name must be 2–40 characters.',
    errNetwork: 'Unable to reach server. Please try again.',
    errSessionExpired: 'Your session expired. Please sign in again to save changes.',
  },
};

const makeDefaultGuestName = (prefix: string) => `${prefix} ${Math.floor(100 + Math.random() * 900)}`;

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
    () => currentUser.name || makeDefaultGuestName(UI_TEXT[lang].guestPlayerPrefix)
  );
  const [selectedAvatar, setSelectedAvatar] = useState<string>(currentUser.avatar || '🐺');
  const [region, setRegion] = useState<'VN' | 'SEA' | 'GLOBAL'>(
    (currentUser.region as 'VN' | 'SEA' | 'GLOBAL') || 'VN'
  );
  const [validationError, setValidationError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleSwitchTab = (next: AccountModalTab) => {
    setActiveTab(next);
    setPassword('');
    setConfirmPassword('');
    setValidationError('');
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

    sound.playCardFlip();
    setIsSubmitting(true);
    setValidationError('');

    try {
      const res = await fetch('/api/accounts/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.token) {
        setValidationError((lang === 'vi' && data?.error) || st.errInvalidPassword);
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
        setValidationError((lang === 'vi' && data?.error) || st.errNetwork);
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
        setValidationError((lang === 'vi' && data?.error) || st.errInvalidUsername);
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
            displayName: cleanName,
            avatar: selectedAvatar,
            region,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          setValidationError((lang === 'vi' && data?.error) || st.errSessionExpired);
          setIsSubmitting(false);
          return;
        }
        if (data.account?.id) {
          savedAccountId = String(data.account.id);
        }
      } catch {
        setValidationError(st.errNetwork);
        setIsSubmitting(false);
        return;
      }
    }

    sound.playCardFlip();
    onSaveProfile(
      {
        id: savedAccountId,
        name: cleanName,
        avatar: selectedAvatar,
        provider: currentUser.provider || 'guest',
        handle: currentUser.handle || 'guest',
        region,
        elo: currentUser.elo,
        matchesPlayed: currentUser.matchesPlayed,
        wins: currentUser.wins,
      },
      authToken
    );
    setIsSubmitting(false);
    onClose();
  };

  const handleSignOut = async () => {
    sound.playCardFlip();
    onSaveProfile(
      {
        name: makeDefaultGuestName(UI_TEXT[lang].guestPlayerPrefix),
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

  const field = (label: string, testId: string | undefined, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="block text-body font-bold mb-1">{label}</span>
      <span className="relative block">
        <input
          type="text"
          data-testid={testId}
          value={value}
          onChange={(e) => set(e.target.value)}
          {...extra}
          className={`w-full h-12 px-3 bg-bg border-2 border-fg-muted rounded-cut text-base text-fg placeholder:text-fg-muted ${extra.autoComplete?.endsWith('password') ? 'pr-12' : ''}`}
        />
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

  const submitLabel = { login: st.loginSubmitBtn, register: st.registerSubmitBtn, profile: st.saveProfileBtn }[activeTab];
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
          <Button variant="primary" data-cta type="submit" form="account-form" busy={isSubmitting} data-testid={submitTestId} className="flex-1 [@media(max-height:500px)]:!min-h-[48px]">
            {isSubmitting ? st.submittingText : submitLabel}
          </Button>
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
            {field(st.usernameLabel, 'login-username-input', username, setUsername, { autoComplete: 'username', placeholder: st.usernamePlaceholder })}
            {field(st.passwordLabel, 'login-password-input', password, setPassword, { type: passwordType, autoComplete: 'current-password', placeholder: st.passwordPlaceholder })}
            <div className={googleReady ? 'space-y-2' : 'hidden'}>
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
            {field(st.displayNameLabel, undefined, displayName, setDisplayName)}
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

        <p className="text-caption text-fg-muted">{st.syncNotice}</p>
      </div>
    </Sheet>
  );
};
