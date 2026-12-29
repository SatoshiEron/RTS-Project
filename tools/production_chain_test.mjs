import assert from 'node:assert/strict';
import GameState from '../js/core/GameState.js';
import City from '../js/entities/City.js';
import { RESOURCE_DEFINITIONS } from '../js/data/resources.js';

function createGame() {
  return new GameState({ points: [], roads: [], provinces: [] });
}

function addProvince(game, owner, resources, buildingId) {
  const province = { id: game.map.provinces.length + 1, owner, resources, buildings: [buildingId] };
  game.map.provinces.push(province);
  return province;
}

function addFactory(game, owner = game.playerId, building = true) {
  const city = new City({ id: game.cities.length + 1, x: 0.5, y: 0.5, owner });
  if (building) city.buildings.push('factory');
  game.cities.push(city);
  return city;
}

const expectedProduction = {
  mine: ['ore', 'ore', 30],
  farm: ['food', 'fertile', 40],
  oil_well: ['oil', 'oil', 24],
  coal_mine: ['coal', 'coal', 30],
  lumber_camp: ['timber', 'timber', 35],
  gas_well: ['natural_gas', 'natural_gas', 24],
  fishery: ['fish', 'fish', 30],
};

for (const [buildingId, [resource, marker, amount]] of Object.entries(expectedProduction)) {
  const game = createGame();
  addProvince(game, game.playerId, [marker], buildingId);
  addProvince(game, game.aiId, [marker], buildingId);
  game.updateEconomy();
  assert.equal(game.resources.get(game.playerId, resource), amount, `${buildingId}: player`);
  assert.equal(game.resources.get(game.aiId, resource), amount, `${buildingId}: ai`);

  game.map.provinces[0].owner = 0;
  game.map.provinces[1].resources = [];
  game.updateEconomy();
  assert.equal(game.resources.get(game.playerId, resource), amount, `${buildingId}: owner required`);
  assert.equal(game.resources.get(game.aiId, resource), amount, `${buildingId}: marker required`);
}

for (const [buildingId, [, marker]] of Object.entries(expectedProduction)) {
  const game = createGame();
  game.playerGold = 10000;
  const province = addProvince(game, game.playerId, [marker], buildingId);
  province.buildings = [];
  assert.equal(game.tryBuild(buildingId, province).ok, true, `${buildingId}: construction`);
  const wrongProvince = { id: 99, owner: game.playerId, resources: [], buildings: [] };
  assert.equal(game.tryBuild(buildingId, wrongProvince).ok, false, `${buildingId}: wrong province`);
}

{
  const game = createGame();
  addFactory(game);
  game.playerOre = 20;
  game.playerCoal = 10;
  game.updateEconomy();
  assert.equal(game.playerOre, 10);
  assert.equal(game.playerCoal, 5);
  assert.equal(game.playerGoods, 20);
  const flow = game.getFactionResourceFlow(game.playerId);
  assert.equal(flow.ore.consumption, 10);
  assert.equal(flow.coal.consumption, 5);
  assert.equal(flow.goods.production, 20);
  assert.equal(flow.goods.net, 20);
}

{
  const game = createGame();
  addFactory(game);
  game.playerOil = 14;
  game.playerTimber = 8;
  game.updateEconomy();
  assert.equal(game.playerOil, 2);
  assert.equal(game.playerGoods, 20);
  assert.equal(game.playerTimber, 6);
}

{
  const game = createGame();
  addFactory(game);
  game.playerTimber = 20;
  game.updateEconomy();
  assert.equal(game.playerTimber, 0);
  assert.equal(game.playerGoods, 20);
}

{
  const game = createGame();
  addFactory(game);
  game.updateEconomy();
  assert.equal(game.playerGoods, 0);
  assert.equal(game.playerOre, 0);
  assert.equal(game.playerCoal, 0);
  game.playerOre = 1;
  game.playerCoal = 100;
  game.updateEconomy();
  assert.equal(game.playerGoods, 0);
  assert.equal(game.playerOre, 1);
  assert.equal(game.playerCoal, 100);
}

{
  const game = createGame();
  const city = addFactory(game);
  city.type = 'factory';
  game.playerTimber = 100;
  game.updateEconomy();
  assert.equal(game.playerGoods, 34);
  game.updateEconomy();
  assert.equal(game.playerGoods, 68);
}

{
  const game = createGame();
  addProvince(game, game.playerId, ['fertile'], 'farm');
  addProvince(game, game.playerId, ['ore'], 'mine');
  game.updateEconomy();
  assert.equal(game.playerFood, 40);
  assert.equal(game.playerOre, 30);
  game.updateEconomy();
  assert.equal(game.playerFood, 80);
  assert.equal(game.playerOre, 60);
}

{
  const game = createGame();
  const flow = game.getFactionResourceFlow(game.playerId);
  const balance = game.resources.getBalance(game.playerId);
  assert.deepEqual(Object.keys(balance), Object.keys(RESOURCE_DEFINITIONS));
  for (const resource of Object.keys(RESOURCE_DEFINITIONS)) {
    assert.equal(balance[resource], resource === 'gold' ? 100 : 0);
    assert.deepEqual(flow[resource], { production: 0, consumption: 0, net: 0 });
  }
}

console.log('Production chain tests: all assertions passed');
