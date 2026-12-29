import assert from 'node:assert/strict';
import InputHandler from '../js/core/InputHandler.js';

function createHandler(province) {
  const shown = [];
  const game = {
    selectedProvince: null,
    selectedPoint: null,
    selectedCity: null,
    selectedUnit: null,
    selectedUnits: [],
    map: { points: [] },
    getCityAt: () => null,
    getProvinceAt: () => province,
  };
  const handler = Object.create(InputHandler.prototype);
  handler.game = game;
  handler.cityPanel = { showProvince: value => shown.push(value), hide() {} };
  handler.unitPanel = { hide() {} };
  handler.airfieldPanel = { hide() {} };
  return { handler, game, shown };
}

const territory = { id: 1, properties: { name: 'Territory_1' } };
const territorySelection = createHandler(territory);
territorySelection.handler.selectCityPointOrProvince(0.5, 0.5);
assert.equal(territorySelection.game.selectedProvince, territory);
assert.deepEqual(territorySelection.shown, [territory]);

const named = { id: 2, properties: { name: 'Province_2' } };
const namedSelection = createHandler(named);
namedSelection.handler.selectCityPointOrProvince(0.4, 0.4);
assert.equal(namedSelection.game.selectedProvince, named);
assert.deepEqual(namedSelection.shown, [named]);

const city = { id: 3, type: 'city' };
const citySelection = createHandler(territory);
citySelection.game.getCityAt = () => city;
let selectedCity = null;
citySelection.handler.selectCity = value => { selectedCity = value; };
citySelection.handler.selectCityPointOrProvince(0.5, 0.5);
assert.equal(selectedCity, city);
assert.deepEqual(citySelection.shown, []);

console.log('Province selection tests: all assertions passed');
