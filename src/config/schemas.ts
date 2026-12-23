import { z } from 'zod';

const timeHHMM = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Format jam harus HH:MM (00:00 - 23:59)');

const hexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Format warna harus hex 6 digit, misal #DC2626');

const weekdayEnum = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);

export const personaConfigSchema = z.object({
  name: z.string().min(1).default('Daiwa'),
  full_name: z.string().min(1).default('Daiwa Scarlet'),
  owner_nickname: z.string().min(1).default('Trainer'),
  language: z.enum(['id', 'en', 'id-en-mix']).default('id'),
  tsundere_level: z.number().int().min(1).max(5).default(3),
  embed_color: hexColor.default('#DC2626'),
  accent_color: hexColor.default('#F59E0B'),
  tone_rules: z.object({
    deep_work_mode: z.string().min(1),
    break_and_casual: z.string().min(1),
    late_night_guard: z.string().min(1),
    social_multi_user: z.string().min(1),
  }),
  catchphrases: z.object({
    greeting: z.array(z.string().min(1)).min(1),
    celebration: z.array(z.string().min(1)).min(1),
    bedtime_warning: z.array(z.string().min(1)).min(1),
  }),
});

export const rhythmConfigSchema = z.object({
  timezone: z.string().min(1).default('Asia/Jakarta'),
  work_days: z.array(weekdayEnum).min(1),
  work_hours: z
    .object({
      start: timeHHMM.default('09:00'),
      end: timeHHMM.default('19:00'),
    })
    .default({ start: '09:00', end: '19:00' }),
  delivery_target: z.string().min(1).default('OWNER_DM'),
  schedule: z.object({
    morning_briefing: timeHHMM,
    midday_lap_split: timeHHMM,
    evening_review: timeHHMM,
    bedtime_hard_stop: timeHHMM,
    weekly_report: z
      .string()
      .regex(
        /^(MON|TUE|WED|THU|FRI|SAT|SUN)\s+([01]\d|2[0-3]):([0-5]\d)$/,
        'Format harus "SUN 19:00"',
      ),
  }),
  quiet_hours: z.object({
    enabled: z.boolean().default(true),
    start: timeHHMM,
    end: timeHHMM,
  }),
  focus_defaults: z.object({
    preset: z.enum(['25-5', '50-10', '90-20']).default('50-10'),
    hydration_reminder_between_blocks: z.boolean().default(true),
    max_missed_nudges: z.number().int().min(0).max(5).default(2),
    auto_enable_secretary_relay: z.boolean().default(true),
  }),
  d2d_multimedia: z
    .object({
      enabled: z.boolean().default(true),
      cloud_url: z.string().url().default('https://d2d-multimedia.altair-d2d.workers.dev'),
      member_name: z.string().min(1).default('Valdo'),
      channel_id: z.string().trim().default('1577601054516838400'),
      local_fallback_path: z.string().trim().default(''),
      report_window: z
        .object({
          start: timeHHMM.default('09:00'),
          end: timeHHMM.default('09:29'),
          preview_time: timeHHMM.default('09:00'),
          auto_submit_time: timeHHMM.default('09:15'),
          final_guard_time: timeHHMM.default('09:25'),
        })
        .default({
          start: '09:00',
          end: '09:29',
          preview_time: '09:00',
          auto_submit_time: '09:15',
          final_guard_time: '09:25',
        }),
      auto_submit: z.boolean().default(true),
    })
    .default({
      enabled: true,
      cloud_url: 'https://d2d-multimedia.altair-d2d.workers.dev',
      member_name: 'Valdo',
      channel_id: '1577601054516838400',
      local_fallback_path: '',
      report_window: {
        start: '09:00',
        end: '09:29',
        preview_time: '09:00',
        auto_submit_time: '09:15',
        final_guard_time: '09:25',
      },
      auto_submit: true,
    }),
  plane: z
    .object({
      enabled: z.boolean().default(true),
      base_url: z.string().url().default('https://api.plane.so'),
      workspace_slug: z.string().min(1).default('kyou'),
      project_id: z.string().min(1).default('1ce6d796-a7d8-4e8a-b0c8-85e59e32741f'),
      user_id: z.string().trim().default(''),
      urgent_days_threshold: z.number().int().min(0).max(14).default(2),
      reminder_times: z.array(timeHHMM).default(['10:00', '15:30']),
    })
    .default({
      enabled: true,
      base_url: 'https://api.plane.so',
      workspace_slug: 'kyou',
      project_id: '1ce6d796-a7d8-4e8a-b0c8-85e59e32741f',
      user_id: '',
      urgent_days_threshold: 2,
      reminder_times: ['10:00', '15:30'],
    }),
});

const modelEntrySchema = z.object({
  provider: z.enum(['google', 'groq', 'openrouter', 'ollama', 'cloudflare', 'cerebras']),
  model: z.string().min(1),
  daily_request_budget: z.number().int().positive(),
  enabled: z.boolean().default(true),
});

const modelProfileSchema = z.object({
  timeout_ms: z.number().int().min(1000).max(120000),
  max_output_tokens: z.number().int().min(64).max(16384),
  chain: z.array(modelEntrySchema).min(1),
});

export const modelsConfigSchema = z.object({
  embedding: z.object({
    mode: z.enum(['local_onnx', 'google']).default('local_onnx'),
    model: z.string().min(1),
  }),
  circuit_breaker: z.object({
    failure_threshold: z.number().int().min(1).max(10).default(2),
    cooldown_seconds: z.number().int().min(10).max(3600).default(60),
  }),
  profiles: z.object({
    chat_agent: modelProfileSchema,
    coding_architect: modelProfileSchema,
    creative_studio: modelProfileSchema,
    fast_classify: modelProfileSchema,
    vision_media: modelProfileSchema,
    audio_stt: z.object({
      provider: z.enum(['groq', 'google', 'openrouter']),
      model: z.string().min(1),
      enabled: z.boolean().default(true),
    }),
  }),
});

const rateLimitRuleSchema = z.object({
  max_requests: z.number().int().positive(),
  window_seconds: z.number().int().positive(),
});

export const permissionsConfigSchema = z.object({
  owner_id: z.string().trim().default(''),
  owner_private_channel_id: z.string().trim().default(''),
  trusted_user_ids: z.array(z.string().trim()).default([]),
  trusted_role_ids: z.array(z.string().trim()).default([]),
  channels: z.object({
    auto_reply_channel_ids: z.array(z.string().trim()).default([]),
    blocked_channel_ids: z.array(z.string().trim()).default([]),
  }),
  rate_limits: z.object({
    owner: rateLimitRuleSchema,
    trusted: rateLimitRuleSchema,
    guest: rateLimitRuleSchema,
  }),
  workspace: z
    .object({
      enabled: z.boolean().default(false),
      allowed_roots: z.array(z.string().trim().min(1)).default([]),
      allow_patch_proposals: z.boolean().default(true),
      blocked_patterns: z.array(z.string().trim().min(1)).default(['.env', '.env.*']),
    })
    .default({
      enabled: false,
      allowed_roots: [],
      allow_patch_proposals: true,
      blocked_patterns: ['.env', '.env.*'],
    }),
  google_drive: z
    .object({
      enabled: z.boolean().default(true),
      max_upload_mb: z.number().min(1).max(100).default(10),
      default_folder_id: z.string().trim().default(''),
      allowed_send_channel_ids: z.array(z.string().trim()).default([]),
    })
    .default({
      enabled: true,
      max_upload_mb: 10,
      default_folder_id: '',
      allowed_send_channel_ids: [],
    }),
});

export type PersonaConfig = z.infer<typeof personaConfigSchema>;
export type RhythmConfig = z.infer<typeof rhythmConfigSchema>;
export type ModelsConfig = z.infer<typeof modelsConfigSchema>;
export type PermissionsConfig = z.infer<typeof permissionsConfigSchema>;

export interface AppConfig {
  persona: PersonaConfig;
  rhythm: RhythmConfig;
  models: ModelsConfig;
  permissions: PermissionsConfig;
}
