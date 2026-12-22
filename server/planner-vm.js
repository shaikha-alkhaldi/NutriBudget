'use strict';
/* Loads the SAME js/data.js and js/planner.js the browser uses, so rules are never duplicated. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const root = path.join(__dirname, '..', 'js');
  const code = fs.readFileSync(path.join(root, 'data.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(root, 'planner.js'), 'utf8') +
    '\n;({ Planner, RECIPES, INGREDIENTS, STORES, LEVEL_SIZE });';
  return vm.runInNewContext(code, { Math, Date, Object, Array, String, Number }, { filename: 'planner-vm' });
}
module.exports = load();
