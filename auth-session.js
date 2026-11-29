const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const PREFIX = '$s1$';
const TTL = 8 * 60 * 60 * 1000;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64url');
  const hash = await scrypt(password, salt, 24, options);
  return PREFIX + salt + '$' + hash.toString('base64url');
}
function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string' || password.length > 128) return false;
  if (!stored.startsWith(PREFIX)) return safeEqual(password, stored);
  const parts = stored.split('$');
  if (parts.length !== 4 || !/^[A-Za-z0-9_-]{22}$/.test(parts[2]) || !/^[A-Za-z0-9_-]{32}$/.test(parts[3])) return false;
  const actual = await scrypt(password, parts[2], 24, options);
  return safeEqual(actual.toString('base64url'), parts[3]);
}

function sessionManager() {
  const sessions = new Map();
  const cookieOptions = req => ({ httpOnly: true, sameSite: 'lax', secure: Boolean(req.secure || process.env.RENDER === 'true'), path: '/' });
  function token(req) {
    const match = /(?:^|;\s*)bp_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    return match?.[1] || '';
  }
  function cleanup() {
    for (const [id, session] of sessions) if (session.expires <= Date.now()) sessions.delete(id);
    while (sessions.size >= 5000) sessions.delete(sessions.keys().next().value);
  }
  return {
    start(req, res, userId) {
      cleanup();
      sessions.delete(token(req));
      const id = crypto.randomBytes(32).toString('hex');
      sessions.set(id, { userId: String(userId), expires: Date.now() + TTL });
      res.cookie('bp_session', id, { ...cookieOptions(req), maxAge: TTL });
    },
    end(req, res) {
      sessions.delete(token(req));
      res.clearCookie('bp_session', cookieOptions(req));
    },
    revoke(userId) {
      for (const [id, session] of sessions) if (session.userId === String(userId)) sessions.delete(id);
    },
    require(req, res, next) {
      const id = token(req), session = sessions.get(id);
      if (!session || session.expires <= Date.now()) {
        sessions.delete(id);
        return res.status(401).json({ erro: 'Sua sessão expirou. Entre novamente.' });
      }
      req.userId = session.userId;
      next();
    }
  };
}
function loginLimiter() {
  const attempts = new Map();
  const windowMs = 15 * 60 * 1000;
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const key = req.ip || 'unknown';
    if (!attempts.has(key) && attempts.size >= 10000) return res.status(429).json({ erro: 'Tente novamente mais tarde.' });
    const entry = attempts.get(key) || { count: 0, until: now + windowMs };
    if (entry.count >= 40) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    entry.count++;
    attempts.set(key, entry);
    next();
  };
}
module.exports = { hashPassword, verifyPassword, sessionManager, loginLimiter, PREFIX };
