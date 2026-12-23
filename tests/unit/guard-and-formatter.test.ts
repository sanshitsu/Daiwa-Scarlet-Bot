import { describe, expect, it } from 'vitest';
import type { PermissionsConfig } from '../../src/config/schemas.js';
import { chunkMessage, formatDuration } from '../../src/discord/formatter.js';
import {
  hasRequiredRole,
  resolveUserRole,
  SlidingWindowRateLimiter,
} from '../../src/discord/guard.js';

const mockPermissions: PermissionsConfig = {
  owner_id: 'owner-1',
  owner_private_channel_id: '',
  trusted_user_ids: ['friend-1'],
  trusted_role_ids: ['role-mod'],
  channels: {
    auto_reply_channel_ids: [],
    blocked_channel_ids: [],
  },
  rate_limits: {
    owner: { max_requests: 60, window_seconds: 600 },
    trusted: { max_requests: 15, window_seconds: 600 },
    guest: { max_requests: 5, window_seconds: 600 },
  },
  workspace: {
    enabled: false,
    allowed_roots: [],
    allow_patch_proposals: true,
    blocked_patterns: ['.env', '.env.*'],
  },
  google_drive: {
    enabled: true,
    max_upload_mb: 10,
    default_folder_id: '',
    allowed_send_channel_ids: [],
  },
};

describe('RBAC Guard & Rate Limiter', () => {
  it('resolves OWNER, TRUSTED (by user/role), and GUEST accurately', () => {
    expect(resolveUserRole('owner-1', [], mockPermissions)).toBe('OWNER');
    expect(resolveUserRole('friend-1', [], mockPermissions)).toBe('TRUSTED');
    expect(resolveUserRole('other-1', ['role-mod'], mockPermissions)).toBe('TRUSTED');
    expect(resolveUserRole('stranger-1', [], mockPermissions)).toBe('GUEST');
  });

  it('enforces role hierarchy correctly', () => {
    expect(hasRequiredRole('OWNER', 'OWNER')).toBe(true);
    expect(hasRequiredRole('OWNER', 'GUEST')).toBe(true);
    expect(hasRequiredRole('TRUSTED', 'OWNER')).toBe(false);
    expect(hasRequiredRole('GUEST', 'TRUSTED')).toBe(false);
  });

  it('blocks requests exceeding sliding window limit and recovers after window', () => {
    const limiter = new SlidingWindowRateLimiter();
    expect(limiter.check('u1', 2, 10, 1000).allowed).toBe(true);
    expect(limiter.check('u1', 2, 10, 2000).allowed).toBe(true);
    const blocked = limiter.check('u1', 2, 10, 3000);
    expect(blocked.allowed).toBe(false);
    // Setelah 10 detik lewat dari request pertama (1000 + 10000 = 11000)
    expect(limiter.check('u1', 2, 10, 11500).allowed).toBe(true);
  });
});

describe('Discord Formatter', () => {
  it('splits long messages cleanly under maxLength', () => {
    const longText = Array.from({ length: 120 }, (_, i) => `Baris ke-${i + 1} uji chunking.`).join(
      '\n',
    );
    const chunks = chunkMessage(longText, 500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(500);
    }
  });

  it('formats durations cleanly', () => {
    expect(formatDuration(3_665_000)).toBe('1j 1m 5d');
  });
});
