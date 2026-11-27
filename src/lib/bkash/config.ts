import { BkashError } from "./errors";

export type BkashConfig = {
  environment: "sandbox";
  apiRoot: URL;
  appKey: string;
  appSecret: string;
  username: string;
  password: string;
  siteUrl: URL;
};

const API_VERSION = "v1.2.0-beta";
const SANDBOX_HOST = "tokenized.sandbox.bka.sh";

function required(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name]?.trim();
  if (!value) throw new BkashError("configuration", "bkash_not_configured");
  return value;
}

export function getBkashConfig(env: NodeJS.ProcessEnv = process.env): BkashConfig {
  const environment = required(env, "BKASH_ENVIRONMENT");
  const baseUrlValue = required(env, "BKASH_BASE_URL");
  const siteUrlValue = required(env, "NEXT_PUBLIC_SITE_URL");
  if (environment !== "sandbox") {
    throw new BkashError("configuration", "bkash_sandbox_only");
  }

  let baseUrl: URL;
  let siteUrl: URL;
  try {
    baseUrl = new URL(baseUrlValue);
    siteUrl = new URL(siteUrlValue);
  } catch {
    throw new BkashError("configuration", "bkash_invalid_configuration");
  }

  const pathParts = baseUrl.pathname.split("/").filter(Boolean);
  const versionIndex = pathParts.indexOf(API_VERSION);
  const extraPath = pathParts.slice(versionIndex + 1);
  const isProduction = env.NODE_ENV === "production";
  if (
    baseUrl.protocol !== "https:" ||
    baseUrl.hostname !== SANDBOX_HOST ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash ||
    versionIndex < 0 ||
    extraPath.length > 2 ||
    (extraPath.length > 0 && extraPath.join("/") !== "tokenized/checkout") ||
    siteUrl.username ||
    siteUrl.password ||
    siteUrl.search ||
    siteUrl.hash ||
    (isProduction && siteUrl.protocol !== "https:")
  ) {
    throw new BkashError("configuration", "bkash_invalid_configuration");
  }

  const apiRoot = new URL(baseUrl);
  apiRoot.pathname = `/${pathParts.slice(0, versionIndex + 1).join("/")}`;
  apiRoot.search = "";
  apiRoot.hash = "";

  return {
    environment: "sandbox",
    apiRoot,
    appKey: required(env, "BKASH_APP_KEY"),
    appSecret: required(env, "BKASH_APP_SECRET"),
    username: required(env, "BKASH_USERNAME"),
    password: required(env, "BKASH_PASSWORD"),
    siteUrl,
  };
}

export function bkashEndpoint(config: BkashConfig, path: string) {
  const root = config.apiRoot.pathname.replace(/\/+$/, "");
  const endpointPath = `${root}/tokenized/checkout/${path.replace(/^\/+/, "")}`;
  return new URL(endpointPath, config.apiRoot.origin);
}
