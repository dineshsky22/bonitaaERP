export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function required(body, fields) {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === null || String(body[f]).trim() === '');
  if (missing.length) throw new HttpError(400, `Missing required field(s): ${missing.join(', ')}`);
}

/** Pick only allowed keys from body, converting '' to null. */
export function pick(body, keys) {
  const out = {};
  for (const k of keys) {
    if (body[k] !== undefined) out[k] = body[k] === '' ? null : body[k];
  }
  return out;
}

/** Build "a = ?, b = ?" and values from an object. */
export function setClause(obj) {
  const keys = Object.keys(obj);
  return { sql: keys.map((k) => `${k} = ?`).join(', '), values: keys.map((k) => obj[k]) };
}

/** Wrap async/sync route handlers so thrown errors reach the error middleware. */
export const h = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
