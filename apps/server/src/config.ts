import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);

const configSchema = z.object({
  API_PORT: port.default(3000),
  /** Address of the website, as typed in the browser. */
  WEB_URL: z.url().default('http://localhost:5173'),
  /** Signs the sign-in cookies. */
  AUTH_SECRET: z.string().min(32),
  POSTGRES_HOST: z.string().default('127.0.0.1'),
  POSTGRES_PORT: port.default(5433),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),
  POSTGRES_DB: z.string().min(1),
  REDIS_HOST: z.string().default('127.0.0.1'),
  REDIS_PORT: port.default(6379),
  /** Redis has 16 numbered databases. Tests use their own. */
  REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
  SMTP_HOST: z.string().default('127.0.0.1'),
  MAILPIT_SMTP_PORT: port.default(1025),
  /** Folder for uploaded photos. */
  UPLOADS_DIR: z.string().default(fileURLToPath(new URL('../../../uploads', import.meta.url))),
  EMAIL_FROM: z.string().default('Auction Platform <no-reply@auction.example>'),
});

export type Config = z.infer<typeof configSchema>;

/** Reads settings from the environment and stops with a clear message if any are wrong. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid settings, check your .env file:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
