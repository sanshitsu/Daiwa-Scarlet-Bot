import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GoogleAuth, OAuth2Client } from 'google-auth-library';
import type { EnvConfig } from '../config/env.js';

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number | null;
  modifiedTime: string | null;
  webViewLink: string | null;
}

export type DriveDownloadResult =
  | {
      ok: true;
      filename: string;
      mimeType: string;
      buffer: Buffer;
      metadata: DriveFileMetadata;
      exportedFromGoogleApp: boolean;
    }
  | {
      ok: false;
      tooLarge?: boolean;
      error: string;
      metadata?: DriveFileMetadata;
    };

export const GOOGLE_EXPORT_MAP: Record<string, { mimeType: string; ext: string }> = {
  'application/vnd.google-apps.document': { mimeType: 'application/pdf', ext: '.pdf' },
  'application/vnd.google-apps.spreadsheet': {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ext: '.xlsx',
  },
  'application/vnd.google-apps.presentation': {
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ext: '.pptx',
  },
  'application/vnd.google-apps.drawing': { mimeType: 'image/png', ext: '.png' },
};

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

export function escapeDriveQueryValue(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return 'Google Doc / Dinamis';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class GoogleDriveService {
  private readonly authMode: 'service_account' | 'oauth2' | 'none';
  private readonly serviceAuth: GoogleAuth | null = null;
  private readonly oauthClient: OAuth2Client | null = null;
  private readonly customTokenProvider?: () => Promise<string>;
  private readonly fetchImpl: typeof fetch;

  constructor(
    env: EnvConfig,
    options?: {
      tokenProvider?: () => Promise<string>;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.customTokenProvider = options?.tokenProvider;
    this.fetchImpl = options?.fetchImpl ?? fetch;

    if (options?.tokenProvider) {
      this.authMode = 'service_account';
      return;
    }

    if (env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON) {
      const credentials = JSON.parse(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON) as Record<
        string,
        unknown
      >;
      this.serviceAuth = new GoogleAuth({
        credentials,
        scopes: [DRIVE_READONLY_SCOPE],
      });
      this.authMode = 'service_account';
      return;
    }

    if (env.GOOGLE_DRIVE_SERVICE_ACCOUNT_PATH) {
      const keyFile = resolve(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_PATH);
      if (existsSync(keyFile)) {
        const credentials = JSON.parse(readFileSync(keyFile, 'utf8')) as Record<string, unknown>;
        this.serviceAuth = new GoogleAuth({
          credentials,
          scopes: [DRIVE_READONLY_SCOPE],
        });
        this.authMode = 'service_account';
        return;
      }
    }

    if (
      env.GOOGLE_DRIVE_CLIENT_ID &&
      env.GOOGLE_DRIVE_CLIENT_SECRET &&
      env.GOOGLE_DRIVE_REFRESH_TOKEN
    ) {
      const client = new OAuth2Client(env.GOOGLE_DRIVE_CLIENT_ID, env.GOOGLE_DRIVE_CLIENT_SECRET);
      client.setCredentials({ refresh_token: env.GOOGLE_DRIVE_REFRESH_TOKEN });
      this.oauthClient = client;
      this.authMode = 'oauth2';
      return;
    }

    this.authMode = 'none';
  }

  public isConfigured(): boolean {
    return this.authMode !== 'none';
  }

  public getAuthMode(): 'service_account' | 'oauth2' | 'none' {
    return this.authMode;
  }

  private async getAccessToken(): Promise<string> {
    if (this.customTokenProvider) {
      return this.customTokenProvider();
    }
    if (this.serviceAuth) {
      const token = await this.serviceAuth.getAccessToken();
      if (!token) throw new Error('Gagal mendapatkan access token Service Account Google Drive.');
      return token;
    }
    if (this.oauthClient) {
      const res = await this.oauthClient.getAccessToken();
      if (!res.token) throw new Error('Gagal refresh access token OAuth2 Google Drive.');
      return res.token;
    }
    throw new Error(
      'Google Drive belum dikonfigurasi. Isi kredensial di .env (lihat docs/GOOGLE_DRIVE_SETUP.md).',
    );
  }

  private async driveFetch(url: string, timeoutMs = 25_000): Promise<Response> {
    const token = await this.getAccessToken();
    const res = await this.fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Google Drive API HTTP ${res.status}: ${errBody.slice(0, 220)}`);
    }
    return res;
  }

  private mapRawFile(raw: Record<string, unknown>): DriveFileMetadata {
    const sizeNum =
      typeof raw.size === 'string'
        ? Number.parseInt(raw.size, 10)
        : typeof raw.size === 'number'
          ? raw.size
          : null;
    return {
      id: String(raw.id ?? ''),
      name: String(raw.name ?? 'untitled'),
      mimeType: String(raw.mimeType ?? 'application/octet-stream'),
      sizeBytes: sizeNum !== null && !Number.isNaN(sizeNum) ? sizeNum : null,
      modifiedTime: typeof raw.modifiedTime === 'string' ? raw.modifiedTime : null,
      webViewLink: typeof raw.webViewLink === 'string' ? raw.webViewLink : null,
    };
  }

  public async searchFiles(params: {
    query: string;
    folderId?: string;
    limit?: number;
  }): Promise<DriveFileMetadata[]> {
    const escaped = escapeDriveQueryValue(params.query.trim());
    const clauses: string[] = [
      'trashed = false',
      "mimeType != 'application/vnd.google-apps.folder'",
    ];

    if (escaped.length > 0) {
      clauses.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
    }
    if (params.folderId && params.folderId.trim().length > 0) {
      clauses.push(`'${escapeDriveQueryValue(params.folderId.trim())}' in parents`);
    }

    const searchParams = new URLSearchParams({
      q: clauses.join(' and '),
      pageSize: String(Math.min(25, Math.max(1, params.limit ?? 10))),
      orderBy: 'modifiedTime desc',
      fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const res = await this.driveFetch(`${DRIVE_API_BASE}/files?${searchParams.toString()}`);
    const data = (await res.json()) as { files?: Array<Record<string, unknown>> };
    return (data.files ?? []).map((f) => this.mapRawFile(f));
  }

  public async listRecentFiles(params?: {
    folderId?: string;
    limit?: number;
  }): Promise<DriveFileMetadata[]> {
    return this.searchFiles({
      query: '',
      folderId: params?.folderId,
      limit: params?.limit ?? 10,
    });
  }

  public async getFileMetadata(fileId: string): Promise<DriveFileMetadata> {
    const fields = encodeURIComponent('id,name,mimeType,size,modifiedTime,webViewLink');
    const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=${fields}&supportsAllDrives=true`;
    const res = await this.driveFetch(url);
    const data = (await res.json()) as Record<string, unknown>;
    return this.mapRawFile(data);
  }

  public async downloadFile(fileId: string, maxBytes: number): Promise<DriveDownloadResult> {
    const metadata = await this.getFileMetadata(fileId);
    if (metadata.mimeType === 'application/vnd.google-apps.folder') {
      return {
        ok: false,
        error: `"${metadata.name}" adalah folder, bukan file. Cari file di dalamnya terlebih dahulu.`,
        metadata,
      };
    }

    if (metadata.sizeBytes !== null && metadata.sizeBytes > maxBytes) {
      return {
        ok: false,
        tooLarge: true,
        error: `Ukuran file "${metadata.name}" (${formatBytes(metadata.sizeBytes)}) melebihi batas upload Discord (${formatBytes(maxBytes)}).`,
        metadata,
      };
    }

    const exportSpec = GOOGLE_EXPORT_MAP[metadata.mimeType];
    const url = exportSpec
      ? `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportSpec.mimeType)}`
      : `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;

    const res = await this.driveFetch(url, 45_000);
    const buffer = Buffer.from(await res.arrayBuffer());

    if (buffer.byteLength > maxBytes) {
      return {
        ok: false,
        tooLarge: true,
        error: `Hasil ekspor "${metadata.name}" (${formatBytes(buffer.byteLength)}) melebihi batas upload Discord (${formatBytes(maxBytes)}).`,
        metadata,
      };
    }

    const filename = exportSpec
      ? metadata.name.toLowerCase().endsWith(exportSpec.ext)
        ? metadata.name
        : `${metadata.name}${exportSpec.ext}`
      : metadata.name;

    return {
      ok: true,
      filename,
      mimeType: exportSpec ? exportSpec.mimeType : metadata.mimeType,
      buffer,
      metadata,
      exportedFromGoogleApp: Boolean(exportSpec),
    };
  }
}
