import type { PermissionsConfig } from '../config/schemas.js';

export type UserRole = 'OWNER' | 'TRUSTED' | 'GUEST';

const ROLE_WEIGHT: Record<UserRole, number> = {
  GUEST: 0,
  TRUSTED: 1,
  OWNER: 2,
};

export function resolveUserRole(
  userId: string,
  memberRoleIds: string[],
  permissions: PermissionsConfig,
): UserRole {
  if (permissions.owner_id.length > 0 && userId === permissions.owner_id) {
    return 'OWNER';
  }
  if (permissions.trusted_user_ids.includes(userId)) {
    return 'TRUSTED';
  }
  if (memberRoleIds.some((id) => permissions.trusted_role_ids.includes(id))) {
    return 'TRUSTED';
  }
  return 'GUEST';
}

export function hasRequiredRole(actual: UserRole, required: UserRole): boolean {
  return ROLE_WEIGHT[actual] >= ROLE_WEIGHT[required];
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  public check(
    key: string,
    maxRequests: number,
    windowSeconds: number,
    nowMs = Date.now(),
  ): { allowed: true; remaining: number } | { allowed: false; retryAfterSeconds: number } {
    const windowMs = windowSeconds * 1000;
    const cutoff = nowMs - windowMs;
    const existing = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (existing.length >= maxRequests) {
      const oldest = existing[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.hits.set(key, existing);
      return { allowed: false, retryAfterSeconds };
    }

    existing.push(nowMs);
    this.hits.set(key, existing);
    return { allowed: true, remaining: maxRequests - existing.length };
  }
}
