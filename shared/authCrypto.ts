import crypto from 'node:crypto';

const SECRET = process.env.DOCMESH_JWT_SECRET ?? 'docmesh-secret-key-2026';

export interface TokenPayload {
  sub: string;
  email: string;
  displayName: string;
  exp: number;
}

export function hashSecret(raw: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(raw, salt, 100_000, 32, 'sha256').toString('hex');
  return `${salt}:${hash}`;
}

export function checkSecret(raw: string, encoded: string): boolean {
  const [salt, expected] = encoded.split(':');
  if (!salt || !expected) return false;
  const actual = crypto.pbkdf2Sync(raw, salt, 100_000, 32, 'sha256').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}

export function issueToken(sub: string, email: string, displayName: string): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({ sub, email, displayName, exp: Math.floor(Date.now() / 1000) + 7200 }),
  ).toString('base64url');
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}

export function parseToken(token: string): TokenPayload | null {
  try {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) return null;
    const expSig = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
    if (s.length !== expSig.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expSig))) return null;
    const data = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as TokenPayload;
    return data.exp >= Math.floor(Date.now() / 1000) ? data : null;
  } catch {
    return null;
  }
}
