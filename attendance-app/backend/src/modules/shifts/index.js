'use strict';

/** Module D: ca làm việc và lịch làm việc. */
module.exports = function registerShifts(app, ctx) {
  require('./shifts.routes')(app, ctx);
  require('./schedules.routes')(app, ctx);
};
