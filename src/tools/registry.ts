import { type ToolSet, tool } from 'ai';
import { hasRequiredRole } from '../discord/guard.js';
import { designTools } from './design.tool.js';
import { noteAndMemoryTools } from './notes.tool.js';
import { PLUGIN_TOOLS } from './plugins/index.js';
import { relayTools } from './relay.tool.js';
import { reminderTools } from './reminders.tool.js';
import { rhythmTools } from './rhythm.tool.js';
import { skillTools } from './skills.tool.js';
import { taskTools } from './tasks.tool.js';
import type { DaiwaToolDefinition, ToolExecutionContext } from './types.js';
import { utilityTools } from './web.tool.js';
import { workspaceTools } from './workspace.tool.js';

export const ALL_DAIWA_TOOLS: DaiwaToolDefinition[] = [
  ...taskTools,
  ...reminderTools,
  ...rhythmTools,
  ...noteAndMemoryTools,
  ...relayTools,
  ...utilityTools,
  ...designTools,
  ...skillTools,
  ...workspaceTools,
  ...PLUGIN_TOOLS,
];

/**
 * Filter ketat berbasis RBAC + Hard Privacy Firewall:
 * Tool privat OWNER tidak pernah didaftarkan ke LLM jika dipanggil di luar konteks OWNER privat.
 */
export function getAllowedToolDefinitions(ctx: ToolExecutionContext): DaiwaToolDefinition[] {
  return ALL_DAIWA_TOOLS.filter((def) => {
    if (!hasRequiredRole(ctx.userRole, def.requiredRole)) {
      return false;
    }
    if (def.requiresOwnerPrivate && !ctx.policy.canUseOwnerTools) {
      return false;
    }
    return true;
  });
}

export function buildScopedToolSet(ctx: ToolExecutionContext): ToolSet {
  const allowed = getAllowedToolDefinitions(ctx);
  const toolSet: ToolSet = {};

  for (const def of allowed) {
    toolSet[def.name] = tool({
      description: def.description,
      inputSchema: def.inputSchema,
      execute: async (args) => {
        // Verifikasi ulang RBAC di runtime sebagai lapisan pertahanan kedua (defense in depth)
        if (!hasRequiredRole(ctx.userRole, def.requiredRole)) {
          return { ok: false, error: 'PERMISSION_DENIED' };
        }
        if (def.requiresOwnerPrivate && !ctx.policy.canUseOwnerTools) {
          return { ok: false, error: 'OWNER_PRIVATE_CONTEXT_REQUIRED' };
        }
        return def.execute(args, ctx);
      },
    });
  }

  return toolSet;
}
