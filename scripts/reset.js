'use strict';
/* npm run reset (or the "Reset Demo" launchers): delete the database and rebuild the demo account.
   The app must be closed first. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const R = require('../server/runtime');

(async () => {
  R.checkNode();
  for (let port = 3000; port < 3020; port++) {
    if (await R.isNutriBudget(port)) {
      console.error('NutriBudget is still running (at http://localhost:' + port + ').');
      console.error('Close the NutriBudget window first, then run the reset again.');
      process.exit(1);
    }
  }
  const base = process.env.NB_DB || path.join(__dirname, '..', 'data', 'nutribudget.db');
  try {
    for (const f of [base, base + '-wal', base + '-shm']) fs.rmSync(f, { force: true });
  } catch (e) {
    console.error('Could not delete the old database (' + e.code + ').');
    console.error('Close the NutriBudget window first, then run the reset again.');
    process.exit(1);
  }
  try {
    execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'seed-demo.js')], { stdio: 'inherit', env: process.env });
  } catch (e) { process.exit(1); }
  console.log('The demo has been reset. Start NutriBudget again to use it.');
})();
