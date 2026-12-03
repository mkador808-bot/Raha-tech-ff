/**
 * Shared route-protection and role-authorization rules for Raha Tech.
 * Enforced server-side in `src/middleware.ts` and API route handlers.
 */

export type AppUserRole = 'patient' | 'doctor' | 'admin';

export type RouteAccessRequirement =
  | { required: false }
  | { required: true; allowedRoles: AppUserRole[] };

export function getRouteAccessRequirement(pathname: string): RouteAccessRequirement {
  if (pathname === '/patient' || pathname.startsWith('/patient/')) {
    return { required: true, allowedRoles: ['patient'] };
  }
  if (pathname === '/doctor' || pathname.startsWith('/doctor/')) {
    return { required: true, allowedRoles: ['doctor'] };
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return { required: true, allowedRoles: ['admin'] };
  }
  if (pathname === '/workspace' || pathname.startsWith('/workspace/')) {
    return { required: true, allowedRoles: ['patient', 'doctor'] };
  }
  return { required: false };
}

export function getDefaultDashboardForRole(role: AppUserRole | null): string {
  if (role === 'admin') return '/admin';
  if (role === 'doctor') return '/doctor/dashboard';
  if (role === 'patient') return '/patient/dashboard';
  return '/';
}

export function isRoleAuthorized(
  userRole: AppUserRole | null,
  allowedRoles: AppUserRole[]
): boolean {
  return userRole !== null && allowedRoles.includes(userRole);
}
