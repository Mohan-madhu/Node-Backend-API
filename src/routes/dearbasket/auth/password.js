const {randomBytes, scrypt, timingSafeEqual} = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const options = {N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024};
const prefix = 'scrypt-v1$';
const encoded = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{64})$/;

// Keep at most two memory-intensive derivations active per worker. Hand
// released slots directly to waiting requests in arrival order.
const waiting = [];
const MAX_WAITING = 16;
let active = 0;
async function key(password, salt) {
  if (active < 2) {
    active++;
  } else {
    if (waiting.length >= MAX_WAITING) {
      throw Object.assign(new Error('Login busy. Try again shortly.'), {status:503, statusCode:503});
    }
    await new Promise(resolve => waiting.push(resolve));
  }
  try {
    return await derive(password, salt, 32, options);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

async function hashPassword(password) {
  if (typeof password !== 'string' || !password.length) throw new Error('Password required');
  const salt = randomBytes(16);
  const digest = await key(password, salt);
  return prefix + salt.toString('hex') + '$' + digest.toString('hex');
}

async function verifyPassword(password, stored) {
  const parts = encoded.exec(stored || '');
  const salt = parts ? Buffer.from(parts[1], 'hex') : randomBytes(16);
  const candidate = await key(password, salt);
  return !!parts && timingSafeEqual(candidate, Buffer.from(parts[2], 'hex'));
}
module.exports = {hashPassword, verifyPassword};
