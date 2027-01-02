// 나눔N LiveKit 생방송 토큰 발급 (외부 의존성 없음 · Node 내장 crypto HS256)
// 환경변수 LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET 는 Vercel 환경변수에만 저장합니다.
// 비밀값(API_SECRET)은 응답·로그 어디에도 남기지 않습니다.
import crypto from 'crypto';

const ROOM_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const IDENTITY_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const TOKEN_TTL_SEC = 2 * 60 * 60; // 2시간

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signJwt(apiKey, apiSecret, claims) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify(claims));
  const body = header + '.' + payload;
  const sig = crypto.createHmac('sha256', apiSecret).update(body).digest('base64url');
  return body + '.' + sig;
}

function cleanName(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }

  const livekitUrl = String(process.env.LIVEKIT_URL || '').trim();
  const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
  if (!livekitUrl || !apiKey || !apiSecret) {
    res.status(500).json({ error: 'livekit_not_configured', message: 'LiveKit configuration is missing on the server.' });
    return;
  }

  let src = req.query && typeof req.query === 'object' ? req.query : {};
  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = null; }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'invalid_body' });
      return;
    }
    src = body;
  }

  const room = String(src.room == null ? '' : src.room).trim();
  if (!ROOM_RE.test(room)) {
    res.status(400).json({ error: 'invalid_room' });
    return;
  }

  const roleRaw = String(src.role == null ? 'viewer' : src.role).trim().toLowerCase();
  let role;
  if (roleRaw === 'host') role = 'host';
  else if (roleRaw === 'viewer' || roleRaw === '') role = 'viewer';
  else {
    res.status(400).json({ error: 'invalid_role' });
    return;
  }

  let identity = String(src.identity == null ? '' : src.identity).trim();
  if (identity && !IDENTITY_RE.test(identity)) {
    res.status(400).json({ error: 'invalid_identity' });
    return;
  }
  if (!identity) {
    identity = (role === 'host' ? 'h_' : 'v_') + crypto.randomBytes(6).toString('hex');
  }

  const name = cleanName(src.name, 80) || (role === 'host' ? '진행자' : '시청자');

  const now = Math.floor(Date.now() / 1000);
  const isHost = role === 'host';
  const claims = {
    iss: apiKey,
    sub: identity,
    name,
    nbf: now - 5,
    iat: now,
    exp: now + TOKEN_TTL_SEC,
    video: {
      roomJoin: true,
      room,
      canPublish: isHost,
      canSubscribe: true,
      canPublishData: isHost,
      canUpdateOwnMetadata: false
    }
  };

  const token = signJwt(apiKey, apiSecret, claims);
  res.status(200).json({ token, url: livekitUrl, room, identity, role, expiresAt: now + TOKEN_TTL_SEC });
}
