/**
 * Environment variable validation helper.
 * Ensures required configuration from `.env.example` is present and non-placeholder
 * in production runtime while allowing local development and `next build` static analysis.
 */

export const REQUIRED_ENV_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_APP_URL",
] as const;

export type RequiredEnvVar = (typeof REQUIRED_ENV_VARS)[number];

const PLACEHOLDER_LITERALS = new Set([
  "https://placeholder.supabase.co",
  "https://your-project-ref.supabase.co",
  "placeholder_anon_key",
  "your_supabase_anon_key_here",
  "placeholder_service_key",
  "your_supabase_service_role_key_here",
]);

export function isPlaceholderEnvValue(value: string | undefined | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return PLACEHOLDER_LITERALS.has(trimmed);
}

export function isProductionRuntime(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.NODE_ENV === "production" && env.NEXT_PHASE !== "phase-production-build";
}

export interface EnvValidationOptions {
  env?: Record<string, string | undefined>;
  vars?: readonly string[];
  forceThrow?: boolean;
}

export interface EnvValidationResult {
  valid: boolean;
  missing: string[];
  placeholders: string[];
}

/**
 * Validates that required environment variables are set and not placeholder values.
 * Fails fast (throws) in production runtime; logs a warning in development/build.
 */
export function validateEnv(options: EnvValidationOptions = {}): EnvValidationResult {
  const env = options.env ?? process.env;
  const varsToCheck = options.vars ?? REQUIRED_ENV_VARS;
  const prodRuntime = options.forceThrow ?? isProductionRuntime(env);

  const missing: string[] = [];
  const placeholders: string[] = [];

  for (const key of varsToCheck) {
    const val = env[key]?.trim();
    if (!val) {
      missing.push(key);
    } else if (isPlaceholderEnvValue(val)) {
      placeholders.push(key);
    }
  }

  const invalidVars = [...missing, ...placeholders];
  const valid = invalidVars.length === 0;

  if (!valid) {
    const details: string[] = [];
    if (missing.length > 0) details.push(`missing: ${missing.join(", ")}`);
    if (placeholders.length > 0) details.push(`placeholder values: ${placeholders.join(", ")}`);
    const message = `[env] Invalid environment configuration (${details.join("; ")})`;

    if (prodRuntime) {
      throw new Error(message);
    }
    console.warn(message);
  }

  return { valid, missing, placeholders };
}

/**
 * Reads a required environment variable. Throws immediately if missing, or if a
 * placeholder value is used in production runtime.
 */
export function getRequiredEnv(
  name: string,
  env: Record<string, string | undefined> = process.env
): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  if (isProductionRuntime(env) && isPlaceholderEnvValue(value)) {
    throw new Error(`Placeholder value is not allowed in production for environment variable: ${name}`);
  }
  return value;
}
