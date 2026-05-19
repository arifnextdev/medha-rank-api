/**
 * @deprecated Use ConfigService from @nestjs/config instead of reading env vars directly.
 * This file reads process.env at import time and bypasses the validated EnvConfig schema.
 * Inject ConfigService in your providers and use configService.get('APP_CLIENT_URL') instead.
 */
export const APP_CLIENT_URL =
  process.env.APP_CLIENT_URL || 'http://localhost:3000';
