import type { DaiwaToolDefinition } from '../types.js';
import { d2dTools } from './d2d.plugin.js';
import { googleDriveTools } from './google-drive.plugin.js';
import { planeTools } from './plane.plugin.js';

/**
 * Extension point untuk menambah integrasi / skill kustom
 * (Google Drive, D2D Multimedia, & Plane sudah aktif).
 */
export const PLUGIN_TOOLS: DaiwaToolDefinition[] = [
  ...googleDriveTools,
  ...d2dTools,
  ...planeTools,
];
