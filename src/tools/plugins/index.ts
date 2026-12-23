import type { DaiwaToolDefinition } from '../types.js';
import { d2dTools } from './d2d.plugin.js';
import { googleDriveTools } from './google-drive.plugin.js';

/**
 * Extension point untuk menambah integrasi / skill kustom
 * (Google Drive & D2D Multimedia sudah aktif; tambah Figma, Notion, Calendar, dll. di sini).
 */
export const PLUGIN_TOOLS: DaiwaToolDefinition[] = [...googleDriveTools, ...d2dTools];
