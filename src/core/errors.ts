export class DaiwaError extends Error {
  public readonly code: string;

  constructor(message: string, code = 'DAIWA_ERROR', options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

export class ConfigValidationError extends DaiwaError {
  public readonly file: string;
  public readonly issues: string[];

  constructor(file: string, issues: string[]) {
    super(`Konfigurasi tidak valid di ${file}:\n- ${issues.join('\n- ')}`, 'CONFIG_INVALID');
    this.file = file;
    this.issues = issues;
  }
}

export class PermissionDeniedError extends DaiwaError {
  constructor(message = 'Kamu tidak memiliki izin untuk menjalankan perintah ini.') {
    super(message, 'PERMISSION_DENIED');
  }
}

export class RateLimitError extends DaiwaError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(`Terlalu cepat! Coba lagi dalam ${retryAfterSeconds} detik.`, 'RATE_LIMITED');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
