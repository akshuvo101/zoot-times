export type BkashReadinessConfig = {
  environment: "sandbox" | "production" | null;
  baseUrl: string | null;
  appKey: boolean;
  appSecret: boolean;
  username: boolean;
  password: boolean;
};

export function inspectBkashReadiness(
  env: Record<string, string | undefined> = process.env
): BkashReadinessConfig {
  const environment = env.BKASH_ENVIRONMENT;
  return {
    environment:
      environment === "sandbox" || environment === "production"
        ? environment
        : null,
    baseUrl: env.BKASH_BASE_URL?.trim() || null,
    appKey: Boolean(env.BKASH_APP_KEY?.trim()),
    appSecret: Boolean(env.BKASH_APP_SECRET?.trim()),
    username: Boolean(env.BKASH_USERNAME?.trim()),
    password: Boolean(env.BKASH_PASSWORD?.trim()),
  };
}

export function isBkashReady(env: Record<string, string | undefined> = process.env) {
  const config = inspectBkashReadiness(env);
  return (
    config.environment !== null &&
    config.baseUrl !== null &&
    config.appKey &&
    config.appSecret &&
    config.username &&
    config.password
  );
}
