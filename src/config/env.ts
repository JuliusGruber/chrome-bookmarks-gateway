import crypto from "node:crypto";
import {
  DEFAULT_CHROME_PROFILE_DIR,
  DEFAULT_HOST,
  DEFAULT_PORT,
  DEFAULT_WEBHOOK_TIMEOUT_MS,
  resolveCdpHttpUrl,
} from "./constants";

export type AuthMode =
  | { enabled: false }
  | { enabled: true; token: string; generated: boolean };

export type StartupConfig = {
  host: string;
  port: number;
  chromeProfileDir: string;
  cdpHttpUrl: string;
  auth: AuthMode;
  /** Accepted Host header names (no port, lower case); null accepts any. */
  allowedHosts: string[] | null;
  webhooks: {
    urls: string[];
    timeoutMs: number;
  };
};

function parsePort(input: string | undefined): number {
  const parsed = Number.parseInt(String(input ?? DEFAULT_PORT), 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 65_535) {
    return DEFAULT_PORT;
  }
  return parsed;
}

function resolveAuthMode(rawToken: string | undefined): AuthMode {
  const normalized = rawToken?.trim();

  if (normalized === "off") {
    return { enabled: false };
  }

  if (normalized && normalized.length > 0) {
    return { enabled: true, token: normalized, generated: false };
  }

  return {
    enabled: true,
    token: crypto.randomBytes(24).toString("hex"),
    generated: true,
  };
}

const LOOPBACK_HOST_NAMES = ["127.0.0.1", "localhost", "[::1]"];

function isLoopbackBind(host: string): boolean {
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}

/**
 * On a loopback bind every client reaches the service under a loopback name,
 * so any other Host header is refused. On a wider bind (the Docker image) the
 * name clients use is not knowable, so the check is off unless ALLOWED_HOSTS
 * names the accepted hosts. Loopback names stay accepted either way.
 */
function resolveAllowedHosts(
  host: string,
  rawAllowedHosts: string | undefined,
): string[] | null {
  const extra = (rawAllowedHosts ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  if (extra.length === 0 && !isLoopbackBind(host)) {
    return null;
  }

  return [...LOOPBACK_HOST_NAMES, ...extra];
}

function isHttpUrl(input: string): boolean {
  try {
    const parsed = new URL(input);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parseWebhookUrls(rawUrls: string | undefined): string[] {
  if (!rawUrls) {
    return [];
  }

  return rawUrls
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .filter((entry) => isHttpUrl(entry));
}

function parseWebhookTimeout(input: string | undefined): number {
  const parsed = Number.parseInt(
    String(input ?? DEFAULT_WEBHOOK_TIMEOUT_MS),
    10,
  );
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_WEBHOOK_TIMEOUT_MS;
  }
  return parsed;
}

export function resolveStartupConfig(env: NodeJS.ProcessEnv): StartupConfig {
  const host = env.HOST?.trim() || DEFAULT_HOST;

  return {
    host,
    port: parsePort(env.PORT),
    chromeProfileDir:
      env.CHROME_PROFILE_DIR?.trim() || DEFAULT_CHROME_PROFILE_DIR,
    cdpHttpUrl: resolveCdpHttpUrl(env),
    auth: resolveAuthMode(env.AUTH_TOKEN),
    allowedHosts: resolveAllowedHosts(host, env.ALLOWED_HOSTS),
    webhooks: {
      urls: parseWebhookUrls(env.WEBHOOK_URLS),
      timeoutMs: parseWebhookTimeout(env.WEBHOOK_TIMEOUT_MS),
    },
  };
}
