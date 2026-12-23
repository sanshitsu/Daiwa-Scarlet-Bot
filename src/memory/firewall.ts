import type { PermissionsConfig } from '../config/schemas.js';
import type { MemoryScope } from '../db/repositories/conversations.repo.js';
import type { UserRole } from '../discord/guard.js';

export interface PrivacyContextInput {
  userId: string;
  userRole: UserRole;
  isDM: boolean;
  channelId: string;
  permissions: PermissionsConfig;
}

export interface PrivacyPolicy {
  isOwnerPrivateContext: boolean;
  defaultWriteScope: MemoryScope;
  allowedReadScopes: MemoryScope[];
  canAccessOwnerOperationalState: boolean;
  canUseOwnerTools: boolean;
}

/**
 * Hard Privacy Firewall — ditegakkan 100% di level kode sebelum query DB dan pemanggilan LLM.
 * Memastikan data `owner_private`, task, jadwal, dan inbox TIDAK PERNAH masuk ke konteks lawan bicara.
 */
export function evaluatePrivacyPolicy(input: PrivacyContextInput): PrivacyPolicy {
  const isOwnerPrivateChannel =
    input.isDM ||
    (input.permissions.owner_private_channel_id.length > 0 &&
      input.channelId === input.permissions.owner_private_channel_id);

  const isOwnerPrivateContext = input.userRole === 'OWNER' && isOwnerPrivateChannel;

  if (isOwnerPrivateContext) {
    return {
      isOwnerPrivateContext: true,
      defaultWriteScope: 'owner_private',
      allowedReadScopes: ['owner_private', 'channel_shared', 'user_public'],
      canAccessOwnerOperationalState: true,
      canUseOwnerTools: true,
    };
  }

  if (input.userRole === 'OWNER' && !isOwnerPrivateChannel) {
    // Owner berbicara di channel server publik: tetap jaga privasi agar bot tidak membocorkan data privat ke channel umum!
    return {
      isOwnerPrivateContext: false,
      defaultWriteScope: 'channel_shared',
      allowedReadScopes: ['channel_shared', 'user_public'],
      canAccessOwnerOperationalState: false,
      canUseOwnerTools: false,
    };
  }

  return {
    isOwnerPrivateContext: false,
    defaultWriteScope: input.isDM ? 'user_public' : 'channel_shared',
    allowedReadScopes: input.isDM ? ['user_public'] : ['channel_shared', 'user_public'],
    canAccessOwnerOperationalState: false,
    canUseOwnerTools: false,
  };
}
