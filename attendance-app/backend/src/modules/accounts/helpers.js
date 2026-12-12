'use strict';
const crypto = require('crypto');

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function randomPassword(len = 10) {
  let out = '';
  for (let i = 0; i < len; i++) out += PASSWORD_ALPHABET[crypto.randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

/** Chỉ các trường được phép gửi ra ngoài; không bao giờ có password_hash. */
function publicUser(u) {
  return {
    id: u.id,
    employee_code: u.employee_code,
    full_name: u.full_name,
    role: u.role,
    hourly_rate: u.hourly_rate,
    active: !!u.active,
    must_change_password: !!u.must_change_password,
  };
}

module.exports = { randomPassword, publicUser };
