'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { createSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase';
import {
  EMAIL_RATE_LIMIT_COOLDOWN_SECONDS,
  isDuplicateEmailSignUp,
  isEmailRateLimitError,
  isLoginRoleMismatch,
} from '@/lib/supabase/auth-errors';
import { DoctorClassification, SpecialtyId } from '@/lib/types';

export type UserRole = 'patient' | 'doctor' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string;
}

export interface AuthActionResult {
  success: boolean;
  user?: AuthUser | null;
  role?: UserRole | null;
  actualRole?: UserRole;
  needsEmailConfirmation?: boolean;
  error?: string;
  errorCode?:
    | 'email_rate_limit'
    | 'duplicate_email'
    | 'role_mismatch'
    | 'signup_in_progress'
    | string;
  retryAfterSeconds?: number;
}

export interface PatientSignUpPayload {
  name: string;
  email: string;
  password: string;
  phone: string;
  age: number;
  gender: 'male' | 'female';
  governorate: string;
  medicalConditions?: string[];
}

export interface DoctorSignUpPayload {
  nameAr: string;
  nameEn: string;
  email: string;
  password: string;
  phone: string;
  whatsapp?: string;
  age: number;
  gender: 'male' | 'female';
  governorate: string;
  clinicAddress: {
    address: string;
    area: string;
    street: string;
    details?: string;
  };
  onlineAvailable: boolean;
  classification: DoctorClassification;
  primarySpecialty: SpecialtyId;
  additionalSpecialties?: SpecialtyId[];
  profilePhoto?: string;
  pricing: {
    inClinic: number;
    online: number;
    session: number;
    followUp: number;
  };
  yearsOfExperience?: number;
  aboutAr?: string;
  aboutEn?: string;
  supportedConditionsAr?: string[];
  supportedConditionsEn?: string[];
}

interface AuthContextType {
  user: AuthUser | null;
  role: UserRole | null;
  loading: boolean;
  isConfigured: boolean;
  signIn: (
    email: string,
    password: string,
    preferredRole?: 'patient' | 'doctor'
  ) => Promise<AuthActionResult>;
  signUpPatient: (payload: PatientSignUpPayload) => Promise<AuthActionResult>;
  signUpDoctor: (payload: DoctorSignUpPayload) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const NOT_CONFIGURED_ERROR =
  'Supabase is not configured. Please set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.';

function mapServerUser(raw: {
  id: string;
  email: string;
  role: string | null;
  fullName: string;
  phone: string | null;
}): AuthUser | null {
  if (raw.role !== 'patient' && raw.role !== 'doctor' && raw.role !== 'admin') {
    return null;
  }
  return {
    id: raw.id,
    name: raw.fullName || raw.email.split('@')[0] || 'Raha User',
    email: raw.email,
    role: raw.role,
    phone: raw.phone ?? undefined,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const signUpInFlightRef = useRef<boolean>(false);
  const emailRateLimitUntilRef = useRef<number>(0);
  const configured = isSupabaseConfigured();

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    if (!configured) {
      setUser(null);
      setLoading(false);
      return null;
    }

    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });

      if (!res.ok) {
        setUser(null);
        return null;
      }

      const data = await res.json();
      if (data?.success && data?.user) {
        const mapped = mapServerUser(data.user);
        setUser(mapped);
        return mapped;
      }

      setUser(null);
      return null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [configured]);

  useEffect(() => {
    // Clean up any legacy demo localStorage state from pre-Supabase builds
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('raha_auth_user');
      } catch {
        // ignore storage errors
      }
    }

    if (!configured) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const supabase = createSupabaseBrowserClient();

    refreshUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setLoading(false);
      } else if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        void refreshUser();
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [configured, refreshUser]);

  const signIn = useCallback(
    async (
      email: string,
      password: string,
      preferredRole?: 'patient' | 'doctor'
    ): Promise<AuthActionResult> => {
      if (!configured) {
        return { success: false, error: NOT_CONFIGURED_ERROR };
      }

      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error || !data.user) {
        return {
          success: false,
          error: error?.message || 'Invalid email or password.',
        };
      }

      // Fetch authoritative server-verified user & role from public.profiles
      let verifiedUser = await refreshUser();

      // If the user is authenticated in Supabase Auth but has no `public.profiles` row yet
      // (e.g., email confirmed outside callback or pre-existing auth user), check sign-up
      // metadata role first before provisioning so mismatched login tabs are rejected cleanly.
      if (!verifiedUser) {
        const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
        const metaRole =
          meta.role === 'patient' || meta.role === 'doctor' ? meta.role : undefined;

        if (metaRole && isLoginRoleMismatch(metaRole, preferredRole)) {
          await supabase.auth.signOut();
          setUser(null);
          return {
            success: false,
            errorCode: 'role_mismatch',
            actualRole: metaRole,
            error:
              metaRole === 'doctor'
                ? 'This is a doctor account. Please use the Doctor login option.'
                : 'This is a patient account. Please use the Patient login option.',
          };
        }

        const initialRole = metaRole ?? preferredRole;

        if (!initialRole) {
          return {
            success: false,
            error:
              'Your account is authenticated, but your profile is not provisioned yet. Please select Patient or Doctor and sign in again.',
          };
        }

        const profileRes = await fetch('/api/auth/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            ...meta,
            role: initialRole,
            email: data.user.email,
          }),
        });

        const profileJson = await profileRes.json().catch(() => null);
        if (!profileRes.ok || !profileJson?.success) {
          return {
            success: false,
            error:
              profileJson?.error ||
              'Failed to provision your profile. Please try again.',
          };
        }

        verifiedUser = await refreshUser();
      }

      if (!verifiedUser) {
        return {
          success: false,
          error:
            'Your account is authenticated, but your profile could not be loaded. Please try signing in again.',
        };
      }

      // Strictly enforce that doctor accounts cannot log in through the patient option, and vice versa
      if (
        (verifiedUser.role === 'patient' || verifiedUser.role === 'doctor') &&
        isLoginRoleMismatch(verifiedUser.role, preferredRole)
      ) {
        await supabase.auth.signOut();
        setUser(null);
        return {
          success: false,
          errorCode: 'role_mismatch',
          actualRole: verifiedUser.role,
          error:
            verifiedUser.role === 'doctor'
              ? 'This is a doctor account. Please use the Doctor login option.'
              : 'This is a patient account. Please use the Patient login option.',
        };
      }

      return {
        success: true,
        user: verifiedUser,
        role: verifiedUser.role,
      };
    },
    [configured, refreshUser]
  );

  const signUpPatient = useCallback(
    async (payload: PatientSignUpPayload): Promise<AuthActionResult> => {
      if (!configured) {
        return { success: false, error: NOT_CONFIGURED_ERROR };
      }

      if (signUpInFlightRef.current) {
        return {
          success: false,
          errorCode: 'signup_in_progress',
          error: 'Registration request is already in progress. Please wait.',
        };
      }

      const now = Date.now();
      if (emailRateLimitUntilRef.current > now) {
        const retryAfterSeconds = Math.ceil((emailRateLimitUntilRef.current - now) / 1000);
        return {
          success: false,
          errorCode: 'email_rate_limit',
          retryAfterSeconds,
          error: `Email rate limit exceeded. Please wait ${retryAfterSeconds} seconds before retrying.`,
        };
      }

      signUpInFlightRef.current = true;
      try {
        const supabase = createSupabaseBrowserClient();
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/api/auth/callback`
            : undefined;

        const metadata = {
          role: 'patient' as const,
          full_name: payload.name.trim(),
          name: payload.name.trim(),
          phone: payload.phone.trim(),
          age: payload.age,
          gender: payload.gender,
          governorate: payload.governorate,
          medicalConditions: payload.medicalConditions ?? [],
        };

        const normalizedEmail = payload.email.trim().toLowerCase();
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password: payload.password,
          options: {
            data: metadata,
            emailRedirectTo: redirectTo,
          },
        });

        if (isDuplicateEmailSignUp(data, error)) {
          return {
            success: false,
            errorCode: 'duplicate_email',
            error: 'This email address is already registered. Please sign in instead.',
          };
        }

        if (error) {
          if (isEmailRateLimitError(error)) {
            emailRateLimitUntilRef.current =
              Date.now() + EMAIL_RATE_LIMIT_COOLDOWN_SECONDS * 1000;
            return {
              success: false,
              errorCode: 'email_rate_limit',
              retryAfterSeconds: EMAIL_RATE_LIMIT_COOLDOWN_SECONDS,
              error: error.message,
            };
          }
          return { success: false, error: error.message };
        }

        // If email confirmation is required, Supabase returns user with session === null
        if (!data.session) {
          return {
            success: true,
            needsEmailConfirmation: true,
            role: 'patient',
          };
        }

        const profileRes = await fetch('/api/auth/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            role: 'patient',
            fullName: payload.name.trim(),
            name: payload.name.trim(),
            email: payload.email.trim(),
            phone: payload.phone.trim(),
            age: payload.age,
            gender: payload.gender,
            governorate: payload.governorate,
            medicalConditions: payload.medicalConditions ?? [],
          }),
        });

        const profileJson = await profileRes.json();
        if (!profileRes.ok || !profileJson?.success) {
          return {
            success: false,
            error: profileJson?.error || 'Failed to create patient profile.',
          };
        }

        const verifiedUser = await refreshUser();
        return {
          success: true,
          user: verifiedUser,
          role: verifiedUser?.role ?? 'patient',
        };
      } finally {
        signUpInFlightRef.current = false;
      }
    },
    [configured, refreshUser]
  );

  const signUpDoctor = useCallback(
    async (payload: DoctorSignUpPayload): Promise<AuthActionResult> => {
      if (!configured) {
        return { success: false, error: NOT_CONFIGURED_ERROR };
      }

      if (signUpInFlightRef.current) {
        return {
          success: false,
          errorCode: 'signup_in_progress',
          error: 'Registration request is already in progress. Please wait.',
        };
      }

      const now = Date.now();
      if (emailRateLimitUntilRef.current > now) {
        const retryAfterSeconds = Math.ceil((emailRateLimitUntilRef.current - now) / 1000);
        return {
          success: false,
          errorCode: 'email_rate_limit',
          retryAfterSeconds,
          error: `Email rate limit exceeded. Please wait ${retryAfterSeconds} seconds before retrying.`,
        };
      }

      signUpInFlightRef.current = true;
      try {
        const supabase = createSupabaseBrowserClient();
        const redirectTo =
          typeof window !== 'undefined'
            ? `${window.location.origin}/api/auth/callback`
            : undefined;

        const cleanPhone = payload.phone.trim();
        const whatsapp = payload.whatsapp || cleanPhone.replace(/[^0-9]/g, '');

        const metadata = {
          role: 'doctor' as const,
          full_name: payload.nameAr.trim() || payload.nameEn.trim(),
          nameAr: payload.nameAr.trim(),
          nameEn: payload.nameEn.trim(),
          phone: cleanPhone,
          whatsapp,
          age: payload.age,
          gender: payload.gender,
          governorate: payload.governorate,
          clinicAddress: payload.clinicAddress,
          onlineAvailable: payload.onlineAvailable,
          classification: payload.classification,
          primarySpecialty: payload.primarySpecialty,
          additionalSpecialties: payload.additionalSpecialties ?? [],
          profilePhoto: payload.profilePhoto ?? null,
          pricing: payload.pricing,
          yearsOfExperience: payload.yearsOfExperience ?? 1,
          aboutAr: payload.aboutAr ?? '',
          aboutEn: payload.aboutEn ?? '',
          supportedConditionsAr: payload.supportedConditionsAr ?? [],
          supportedConditionsEn: payload.supportedConditionsEn ?? [],
        };

        const normalizedEmail = payload.email.trim().toLowerCase();
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password: payload.password,
          options: {
            data: metadata,
            emailRedirectTo: redirectTo,
          },
        });

        if (isDuplicateEmailSignUp(data, error)) {
          return {
            success: false,
            errorCode: 'duplicate_email',
            error: 'This email address is already registered. Please sign in instead.',
          };
        }

        if (error) {
          if (isEmailRateLimitError(error)) {
            emailRateLimitUntilRef.current =
              Date.now() + EMAIL_RATE_LIMIT_COOLDOWN_SECONDS * 1000;
            return {
              success: false,
              errorCode: 'email_rate_limit',
              retryAfterSeconds: EMAIL_RATE_LIMIT_COOLDOWN_SECONDS,
              error: error.message,
            };
          }
          return { success: false, error: error.message };
        }

        if (!data.session) {
          return {
            success: true,
            needsEmailConfirmation: true,
            role: 'doctor',
          };
        }

        const profileRes = await fetch('/api/auth/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            ...metadata,
            fullName: metadata.full_name,
            email: payload.email.trim(),
          }),
        });

        const profileJson = await profileRes.json();
        if (!profileRes.ok || !profileJson?.success) {
          return {
            success: false,
            error: profileJson?.error || 'Failed to create doctor profile.',
          };
        }

        const verifiedUser = await refreshUser();
        return {
          success: true,
          user: verifiedUser,
          role: verifiedUser?.role ?? 'doctor',
        };
      } finally {
        signUpInFlightRef.current = false;
      }
    },
    [configured, refreshUser]
  );

  const logout = useCallback(async () => {
    if (configured) {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
    }
    setUser(null);
  }, [configured]);

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || null,
        loading,
        isConfigured: configured,
        signIn,
        signUpPatient,
        signUpDoctor,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
