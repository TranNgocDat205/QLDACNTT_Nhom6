'use strict';
// In nội dung CSDL ra màn hình để xem nhanh: node show.js [đường-dẫn-file.db]
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const file = path.resolve(process.argv[2] || path.join(__dirname, 'attendance.db'));
const db = new DatabaseSync(file, { readOnly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();

console.log(`CSDL: ${file}\n`);
for (const { name } of tables) {
  const n = db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get().n;
  console.log(`== ${name} (${n} dòng)`);
  const cols = name === 'users' ? 'id, employee_code, full_name, role, hourly_rate, active, must_change_password' : '*';
  const rows = db.prepare(`SELECT ${cols} FROM ${name} LIMIT 5`).all();
  if (rows.length) console.table(rows.map((r) => ({ ...r })));
  console.log();
}
