import type { Request, Response, NextFunction } from "express";
import type { IncomingMessage } from "node:http";
import type { AuthMode } from "../config/env";

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) {
    return null;
  }

  const [scheme, token] = authHeader.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token;
}

function resolveAuthToken(
  authHeader: string | undefined,
  queryToken: string | null,
): string | null {
  return extractBearerToken(authHeader) ?? queryToken;
}

function readUpgradeQueryToken(req: IncomingMessage): string | null {
  if (!req.url) {
    return null;
  }

  const baseUrl = "http://localhost";
  let parsed: URL;
  try {
    parsed = new URL(req.url, baseUrl);
  } catch {
    return null;
  }

  const token = parsed.searchParams.get("access_token");
  return token && token.length > 0 ? token : null;
}

export function isAuthorizedUpgradeRequest(
  req: IncomingMessage,
  auth: AuthMode,
): boolean {
  if (!auth.enabled) {
    return true;
  }

  const authHeader = Array.isArray(req.headers.authorization)
    ? req.headers.authorization[0]
    : req.headers.authorization;
  const token = resolveAuthToken(authHeader, readUpgradeQueryToken(req));
  return Boolean(token && token === auth.token);
}

export function createAuthMiddleware(auth: AuthMode) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!auth.enabled) {
      next();
      return;
    }

    const token = resolveAuthToken(req.header("authorization"), null);
    if (!token || token !== auth.token) {
      res.status(401).json({
        error: "Unauthorized",
      });
      return;
    }

    next();
  };
}

/**
 * Browsers attach an Origin header to cross-origin requests and to every
 * WebSocket handshake; curl and Node clients do not. Refusing such requests
 * stops a web page from driving the gateway through the user's browser,
 * which a loopback bind and AUTH_TOKEN=off do not prevent.
 */
export function hasBrowserOrigin(req: IncomingMessage): boolean {
  return req.headers.origin !== undefined;
}

export function rejectBrowserOrigin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (hasBrowserOrigin(req)) {
    res.status(403).json({
      error: "Forbidden",
    });
    return;
  }

  next();
}

/** Host header as `name`, `name:port`, `[v6]` or `[v6]:port`; nothing else. */
const HOST_HEADER_PATTERN = /^(\[[^\]]+\]|[^:@/\s]+)(?::\d+)?$/;

/**
 * A page that points its own hostname at this machine (DNS rebinding) makes
 * same-origin requests, which carry no Origin header, so the Origin refusal
 * does not see them. Its Host header still names the page's hostname, never
 * this service. `allowedHosts` lists the accepted names without port, in
 * lower case; null or undefined accepts any Host.
 */
export function isAllowedHost(
  req: IncomingMessage,
  allowedHosts: string[] | null | undefined,
): boolean {
  if (!allowedHosts) {
    return true;
  }

  const match = HOST_HEADER_PATTERN.exec(req.headers.host ?? "");
  return match !== null && allowedHosts.includes(match[1].toLowerCase());
}

export function createHostGuard(allowedHosts: string[] | null | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isAllowedHost(req, allowedHosts)) {
      res.status(403).json({
        error: "Forbidden",
      });
      return;
    }

    next();
  };
}
