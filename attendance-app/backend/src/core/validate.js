'use strict';
const { HttpError } = require('./errors');

const MAX_RANGE_DAYS = 93;
const MAX_AMOUNT = 1_000_000_000;

function asInt(v, field, { min = 0, max = MAX_AMOUNT } = {}) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new HttpError(400, `${field} không hợp lệ`, 'VALIDATION');
  }
  return v;
}

function asText(v, field, max = 100) {
  if (typeof v !== 'string' || v.trim().length === 0 || v.trim().length > max) {
    throw new HttpError(400, `${field} không hợp lệ`, 'VALIDATION');
  }
  return v.trim();
}

module.exports = { asInt, asText, MAX_RANGE_DAYS, MAX_AMOUNT };
