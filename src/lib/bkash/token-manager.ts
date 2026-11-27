import { BkashError } from "./errors";
import type { BkashConfig } from "./config";
import { bkashEndpoint } from "./config";

type TokenResponse = {
  id_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  statusCode?: unknown;
};

type TokenState = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  refreshAt: number;
};

type Fetcher = typeof fetch;

const TOKEN_TIMEOUT_MS = 25_000;

export class BkashTokenManager {
  private token: TokenState | null = null;
  private pending: Promise<string> | null = null;
  private tokenCalls: number[] = [];

  constructor(
    private readonly config: BkashConfig,
    private readonly fetcher: Fetcher = fetch,
    private readonly now: () => number = Date.now
  ) {}

  async getToken() {
    if (this.token && this.now() < this.token.refreshAt) return this.token.accessToken;
    if (this.pending) return this.pending;

    this.pending = this.obtainToken()
      .then((token) => token)
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  async refreshAfterAuthenticationFailure(rejectedToken: string) {
    if (this.token?.accessToken === rejectedToken) {
      this.token.refreshAt = 0;
    }
    return this.getToken();
  }

  private async obtainToken() {
    if (this.token) {
      return this.refreshToken(this.token.refreshToken);
    }
    return this.grantToken();
  }

  private async grantToken() {
    const response = await this.requestToken("token/grant", {
      app_key: this.config.appKey,
      app_secret: this.config.appSecret,
    });
    return this.saveToken(response);
  }

  private async refreshToken(refreshToken: string) {
    const response = await this.requestToken("token/refresh", {
      app_key: this.config.appKey,
      app_secret: this.config.appSecret,
      refresh_token: refreshToken,
    });
    return this.saveToken(response);
  }

  private async requestToken(path: string, body: Record<string, string>) {
    this.reserveTokenCall();
    let response: Response;
    try {
      response = await this.fetcher(bkashEndpoint(this.config, path), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          username: this.config.username,
          password: this.config.password,
        },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
    } catch {
      throw new BkashError("unavailable", "bkash_auth_unavailable");
    }

    const data = await this.parseResponse(response);
    if (
      !response.ok ||
      (data.statusCode !== undefined && data.statusCode !== "0000")
    ) {
      throw new BkashError("authentication", "bkash_auth_rejected");
    }
    return data;
  }

  private async parseResponse(response: Response): Promise<TokenResponse> {
    try {
      const text = await response.text();
      if (text.length > 32_768) throw new Error();
      const data: unknown = JSON.parse(text);
      if (typeof data !== "object" || data === null || Array.isArray(data)) {
        throw new Error();
      }
      return data as TokenResponse;
    } catch {
      throw new BkashError("invalid_response", "bkash_auth_invalid_response");
    }
  }

  private saveToken(data: TokenResponse) {
    const accessToken = data.id_token;
    const refreshToken = data.refresh_token;
    const expiresIn = Number(data.expires_in);
    if (
      typeof accessToken !== "string" ||
      accessToken.length < 1 ||
      accessToken.length > 8192 ||
      typeof refreshToken !== "string" ||
      refreshToken.length < 1 ||
      refreshToken.length > 16_384 ||
      !Number.isFinite(expiresIn) ||
      expiresIn < 60 ||
      expiresIn > 86_400
    ) {
      throw new BkashError("invalid_response", "bkash_auth_invalid_response");
    }

    const expiresAt = this.now() + expiresIn * 1000;
    this.token = {
      accessToken,
      refreshToken,
      expiresAt,
      refreshAt: expiresAt - 5 * 60 * 1000,
    };
    return accessToken;
  }

  private reserveTokenCall() {
    const cutoff = this.now() - 60 * 60 * 1000;
    this.tokenCalls = this.tokenCalls.filter((time) => time > cutoff);
    if (this.tokenCalls.length >= 2) {
      throw new BkashError("authentication", "bkash_token_refresh_limited");
    }
    this.tokenCalls.push(this.now());
  }
}

let processTokenManager: BkashTokenManager | undefined;

export function getBkashTokenManager(config: BkashConfig) {
  if (!processTokenManager) processTokenManager = new BkashTokenManager(config);
  return processTokenManager;
}
