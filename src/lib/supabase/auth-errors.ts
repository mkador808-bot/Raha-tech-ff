export interface SupabaseLikeError {
  message?: string;
  code?: string;
  status?: number;
}

export interface SupabaseSignUpDataLike {
  user?: {
    identities?: unknown[] | null;
  } | null;
}

export const EMAIL_RATE_LIMIT_COOLDOWN_SECONDS = 60;

/**
 * Detects Supabase Auth email rate-limit errors (e.g., `over_email_send_rate_limit`,
 * HTTP 429, or "email rate limit exceeded").
 */
export function isEmailRateLimitError(
  error: SupabaseLikeError | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === 'over_email_send_rate_limit') return true;
  if (error.status === 429) return true;
  const msg = (error.message ?? '').toLowerCase();
  return (
    msg.includes('email rate limit exceeded') ||
    msg.includes('over_email_send_rate_limit') ||
    msg.includes('too many requests')
  );
}

/**
 * Detects duplicate-email registration attempts in Supabase Auth:
 * 1. Explicit error codes/messages (`user_already_exists`, "already registered", Postgres `23505`).
 * 2. Supabase's obfuscated anti-enumeration response when email confirmation is enabled:
 *    `error === null` and `data.user.identities` is an empty array `[]`.
 */
export function isDuplicateEmailSignUp(
  data: SupabaseSignUpDataLike | null | undefined,
  error: SupabaseLikeError | null | undefined
): boolean {
  if (error) {
    if (error.code === 'user_already_exists' || error.code === '23505') {
      return true;
    }
    const msg = (error.message ?? '').toLowerCase();
    if (
      msg.includes('already registered') ||
      msg.includes('already exists') ||
      msg.includes('duplicate key')
    ) {
      return true;
    }
  }

  if (
    data?.user &&
    Array.isArray(data.user.identities) &&
    data.user.identities.length === 0
  ) {
    return true;
  }

  return false;
}

/**
 * Enforces that a patient cannot log in through the doctor login option,
 * and a doctor cannot log in through the patient login option.
 */
export function isLoginRoleMismatch(
  actualRole: 'patient' | 'doctor' | 'admin' | null | undefined,
  expectedRole: 'patient' | 'doctor' | undefined
): boolean {
  if (!expectedRole || !actualRole) return false;
  if (actualRole === 'admin') return false;
  return actualRole !== expectedRole;
}

/**
 * Returns a clear bilingual user-facing message when an account's authoritative
 * role does not match the selected login option.
 */
export function getRoleMismatchMessage(
  language: 'ar' | 'en',
  actualRole: 'patient' | 'doctor'
): string {
  if (actualRole === 'doctor') {
    return language === 'ar'
      ? 'هذا البريد الإلكتروني مسجل كحساب طبيب وليس مريض. يرجى اختيار خيار «دخول كطبيب» لتسجيل الدخول.'
      : 'This is a doctor account, not a patient account. Please select the Doctor login option to sign in.';
  }
  return language === 'ar'
    ? 'هذا البريد الإلكتروني مسجل كحساب مريض وليس طبيب. يرجى اختيار خيار «دخول كمريض» لتسجيل الدخول.'
    : 'This is a patient account, not a doctor account. Please select the Patient login option to sign in.';
}

/**
 * Returns a clear bilingual user-facing message when an email is already registered.
 */
export function getDuplicateEmailMessage(
  language: 'ar' | 'en',
  role: 'patient' | 'doctor'
): string {
  if (role === 'doctor') {
    return language === 'ar'
      ? 'هذا البريد الإلكتروني مسجل بالفعل لحساب آخر. يُسمح بحساب واحد وبريد إلكتروني واحد فقط لكل طبيب — يرجى تسجيل الدخول بحسابك الحالي.'
      : 'This email address is already registered. Each doctor is allowed only one account and one unique email — please sign in to your existing account.';
  }
  return language === 'ar'
    ? 'هذا البريد الإلكتروني مسجل بالفعل. يرجى تسجيل الدخول بحسابك الحالي بدلاً من إنشاء حساب جديد.'
    : 'This email address is already registered. Please sign in to your existing account instead of creating a duplicate.';
}

/**
 * Returns a clear bilingual user-facing message for email rate-limit errors
 * explaining why it occurred and when/how to retry.
 */
export function getEmailRateLimitMessage(
  language: 'ar' | 'en',
  retryAfterSeconds = EMAIL_RATE_LIMIT_COOLDOWN_SECONDS
): string {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  if (language === 'ar') {
    return `تم تجاوز الحد المسموح به لإرسال رسائل التحقق عبر البريد الإلكتروني مؤقتاً. إذا كنت قد أنشأت حساباً بالفعل، يرجى التحقق من بريدك الوارد أو مجلد الرسائل غير المرغوب فيها أو تسجيل الدخول مباشرة. وإلا يرجى الانتظار ${seconds} ثانية قبل المحاولة مرة أخرى (يفرض مزود البريد الافتراضي حداً أقصى ساعياً للرسائل).`;
  }
  return `Too many verification emails have been sent recently. If you already registered, please check your inbox/spam folder or sign in directly. Otherwise, wait ${seconds} seconds before retrying (Supabase's default email service also enforces an hourly sending limit).`;
}
