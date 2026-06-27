import { createHmac, timingSafeEqual } from 'node:crypto';

type AuthTokenPayload = {
  sub: string;
  username: string;
  iat: number;
  exp: number;
};

type AuthUser = {
  id: string;
  username: string;
};

function encodePart(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodePart<T>(value: string): T | null {
  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function sign(unsignedToken: string, secret: string) {
  return createHmac('sha256', secret).update(unsignedToken).digest('base64url');
}

export function signAuthToken(user: AuthUser, secret: string, ttlSeconds = 60 * 60 * 24 * 30) {
  const now = Math.floor(Date.now() / 1000);
  const header = encodePart({ alg: 'HS256', typ: 'JWT' });
  const payload = encodePart({
    sub: user.id,
    username: user.username,
    iat: now,
    exp: now + ttlSeconds,
  } satisfies AuthTokenPayload);
  const unsignedToken = `${header}.${payload}`;
  return `${unsignedToken}.${sign(unsignedToken, secret)}`;
}

export function verifyAuthToken(token: string, secret: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  const unsignedToken = `${header}.${payload}`;
  const expected = sign(unsignedToken, secret);
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length) return null;
  if (!timingSafeEqual(expectedBuffer, signatureBuffer)) return null;

  const decoded = decodePart<AuthTokenPayload>(payload);
  if (!decoded?.sub || !decoded.username || !decoded.exp) return null;
  if (decoded.exp <= Math.floor(Date.now() / 1000)) return null;

  return { id: decoded.sub, username: decoded.username };
}
