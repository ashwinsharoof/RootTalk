import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const FPNV_JWKS_URL = 'https://fpnv.googleapis.com/v1beta/jwks';

interface FirebaseAppletConfig {
  projectId: string;
  messagingSenderId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const raw = fs.readFileSync(
    path.resolve(__dirname, 'firebase-applet-config.json'),
    'utf-8',
  );
  return JSON.parse(raw) as FirebaseAppletConfig;
}

const firebaseConfig = loadFirebaseConfig();

interface JwkKey extends crypto.JsonWebKey {
  kid: string;
}

let cachedJwks: { keys: JwkKey[]; fetchedAt: number } | null = null;
const issuedNonces = new Map<string, number>();

function pruneNonces() {
  const now = Date.now();
  for (const [key, expiresAt] of issuedNonces.entries()) {
    if (expiresAt <= now) {
      issuedNonces.delete(key);
    }
  }
}

async function getFpnvJwks(): Promise<JwkKey[]> {
  const now = Date.now();
  if (cachedJwks && now - cachedJwks.fetchedAt < 10 * 60 * 1000) {
    return cachedJwks.keys;
  }

  const res = await fetch(FPNV_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase PNV JWKS (${res.status}).`);
  }
  const body = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedJwks = { keys, fetchedAt: now };
  return keys;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf-8');
  return JSON.parse(json) as T;
}

async function verifyFpnvToken(
  token: string,
  expectedNonce?: string,
  allowTestMode = false,
) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'ES256' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key ID.');
  }

  const keys = await getFpnvJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Signing key ID not found in Firebase PNV JWKS.');
  }

  const publicKey = crypto.createPublicKey({
    key: jwk as crypto.JsonWebKey,
    format: 'jwk',
  });

  const isSignatureValid = crypto.verify(
    'sha256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf-8'),
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(sigB64, 'base64url'),
  );

  if (!isSignatureValid) {
    throw new Error('Invalid ES256 token signature.');
  }

  const claims = decodeBase64UrlJson<{
    iss?: string;
    aud?: string | string[];
    sub?: string;
    exp?: number;
    nonce?: string;
    phone_number?: string;
    test_number?: boolean;
  }>(payloadB64);

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) {
    throw new Error('PNV token has expired.');
  }

  const expectedIssuer = `https://fpnv.googleapis.com/projects/${firebaseConfig.messagingSenderId}`;
  if (claims.iss !== expectedIssuer) {
    throw new Error('Invalid PNV token issuer for this Firebase project.');
  }

  const audList = Array.isArray(claims.aud)
    ? claims.aud
    : claims.aud
      ? [claims.aud]
      : [];
  const validAud = audList.some(
    (a) =>
      a.includes(firebaseConfig.projectId) ||
      a.includes(firebaseConfig.messagingSenderId),
  );
  if (!validAud) {
    throw new Error('Token audience does not match this Firebase project.');
  }

  if (claims.test_number === true && !allowTestMode) {
    throw new Error('Test-mode PNV tokens are rejected in production mode.');
  }

  if (expectedNonce && claims.nonce !== expectedNonce) {
    throw new Error('Token nonce mismatch.');
  }

  if (claims.nonce && issuedNonces.has(claims.nonce)) {
    const exp = issuedNonces.get(claims.nonce) ?? 0;
    issuedNonces.delete(claims.nonce);
    if (exp <= Date.now()) {
      throw new Error('Issued nonce has expired.');
    }
  }

  const phoneNumber = claims.phone_number || claims.sub || '';
  if (!/^\+[1-9]\d{6,14}$/.test(phoneNumber)) {
    throw new Error('Verified E.164 phone number missing in token claims.');
  }

  return {
    verified: true,
    phoneNumber,
    isTestNumber: Boolean(claims.test_number),
    expiresAt: claims.exp,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, projectId: firebaseConfig.projectId });
  });

  app.get('/api/pnv/nonce', (_req: Request, res: Response) => {
    pruneNonces();
    const nonce = crypto.randomBytes(32).toString('hex');
    issuedNonces.set(nonce, Date.now() + 5 * 60 * 1000);
    res.json({ nonce, expiresInSeconds: 300 });
  });

  app.post('/api/pnv/verify', async (req: Request, res: Response) => {
    try {
      const { token, nonce, allowTestMode } = (req.body ?? {}) as {
        token?: unknown;
        nonce?: unknown;
        allowTestMode?: unknown;
      };

      if (typeof token !== 'string' || token.length < 20 || token.length > 8192) {
        res.status(400).json({ error: 'Valid PNV token string is required.' });
        return;
      }

      const expectedNonce = typeof nonce === 'string' && nonce.trim() ? nonce.trim() : undefined;
      const result = await verifyFpnvToken(
        token.trim(),
        expectedNonce,
        allowTestMode === true,
      );
      res.json(result);
    } catch (err) {
      res.status(401).json({
        verified: false,
        error: err instanceof Error ? err.message : 'PNV token verification failed.',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RootTalk server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
