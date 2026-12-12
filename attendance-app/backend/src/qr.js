'use strict';
const crypto = require('crypto');

const PREFIX = 'ATT1';

function sig(secret, window) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${PREFIX}.${window}`)
    .digest()
    .subarray(0, 16)
    .toString('base64url');
}

/** Token đổi mỗi `stepSeconds` giây; hợp lệ trong cửa sổ hiện tại và cửa sổ liền trước. */
function issueQrToken(secret, nowMs, stepSeconds) {
  const window = Math.floor(nowMs / 1000 / stepSeconds);
  return {
    token: `${PREFIX}.${window}.${sig(secret, window)}`,
    refresh_in: Math.max(1, stepSeconds - Math.floor((nowMs / 1000) % stepSeconds)),
  };
}

function verifyQrToken(secret, token, nowMs, stepSeconds) {
  if (typeof token !== 'string' || token.length > 100) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX || !/^\d{1,12}$/.test(parts[1])) return false;
  const window = Number(parts[1]);
  const current = Math.floor(nowMs / 1000 / stepSeconds);
  if (window > current || window < current - 1) return false;
  const expected = Buffer.from(sig(secret, window));
  const given = Buffer.from(parts[2]);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

module.exports = { issueQrToken, verifyQrToken };
