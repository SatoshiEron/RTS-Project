import assert from 'node:assert/strict';
import GameState from '../js/core/GameState.js';
import City from '../js/entities/City.js';

function createGame() {
  const game = new GameState({ points: [], roads: [], provinces: [] });
  game.gameStarted = true;
  return game;
}

function addCity(game, type = 'city', owner = game.playerId) {
  const city = new City({
    id: game.cities.length + 1,
    name: `${type}-${cityId(game)}`,
    x: 0.5,
    y: 0.5,
    type,
    owner,
  });
  game.cities.push(city);
  return city;
}

function cityId(game) {
  return game.cities.length + 1;
}

function setBalances(game, owner, values) {
  const prefix = owner === game.playerId ? 'player' : 'ai';
  for (const resource of ['Gold', 'Ore', 'Goods', 'Food', 'Oil', 'Coal', 'Timber', 'NaturalGas', 'Fish']) {
    game[`${prefix}${resource}`] = values[resource.toLowerCase()] || 0;
  }
}

function balances(game, owner) {
  return game.resources.getBalance(owner, ['gold', 'ore', 'goods', 'food']);
}

function setReserve(game, owner, value = 10000) {
  game.getFactionEconomy(owner).reservePool = value;
}

const game = createGame();
const player = game.playerId;
const ai = game.aiId;

setBalances(game, player, { gold: 100, ore: 20, goods: 30, food: 40 });
assert.equal(game.resources.get(player, 'gold'), 100);
assert.deepEqual(game.resources.getBalance(player), {
  gold: 100, ore: 20, goods: 30, food: 40,
  oil: 0, coal: 0, timber: 0, natural_gas: 0, fish: 0,
});
assert.deepEqual(game.resources.getBalance(player, ['gold', 'food']), { gold: 100, food: 40 });
assert.equal(game.resources.add(player, { gold: 5, ore: 2 }).ok, true);
assert.deepEqual(balances(game, player), { gold: 105, ore: 22, goods: 30, food: 40 });

const beforeFailure = balances(game, player);
const failed = game.resources.spend(player, { gold: 1, ore: 100, goods: 100 });
assert.equal(failed.ok, false);
assert.equal(failed.reason, 'insufficient_resources');
assert.deepEqual(failed.missing, { ore: 78, goods: 70 });
assert.deepEqual(balances(game, player), beforeFailure);

const oneMissing = game.resources.canAfford(player, { gold: 200 });
assert.equal(oneMissing.ok, false);
assert.deepEqual(oneMissing.missing, { gold: 95 });
assert.equal(game.resources.spend(player, { gold: 5, ore: 2, goods: 3, food: 4 }).ok, true);
assert.deepEqual(balances(game, player), { gold: 100, ore: 20, goods: 27, food: 36 });

setBalances(game, ai, { gold: 50, ore: 5, goods: 6, food: 7 });
assert.equal(game.resources.spend(ai, { gold: 10, ore: 1, goods: 2, food: 3 }).ok, true);
assert.deepEqual(balances(game, ai), { gold: 40, ore: 4, goods: 4, food: 4 });
assert.deepEqual(balances(game, player), { gold: 100, ore: 20, goods: 27, food: 36 });
assert.equal(game.resources.add(ai, { fuel: 1 }).ok, false);
assert.equal(game.resources.spend(player, { gold: -1 }).ok, false);

const factory = addCity(game, 'factory');
setBalances(game, player, { gold: 1000, ore: 100, goods: 100, food: 100 });
setReserve(game, player);
const recruited = game.tryRecruitUnit(factory, 'armored');
assert.equal(recruited.ok, true);
assert.deepEqual(balances(game, player), { gold: 930, ore: 90, goods: 85, food: 100 });
assert.equal(game.getFactionEconomy(player).reservePool, 9600);

for (const test of [
  { type: 'infantry', resource: 'gold', balances: { gold: 0, ore: 100, goods: 100, food: 100 } },
  { type: 'armored', resource: 'ore', balances: { gold: 1000, ore: 0, goods: 100, food: 100 } },
  { type: 'motorized', resource: 'goods', balances: { gold: 1000, ore: 100, goods: 0, food: 100 } },
  { type: 'infantry', resource: 'food', balances: { gold: 1000, ore: 100, goods: 100, food: 0 } },
]) {
  setBalances(game, player, test.balances);
  setReserve(game, player);
  const before = balances(game, player);
  const unitsBefore = game.units.length;
  const result = game.tryRecruitUnit(factory, test.type);
  assert.equal(result.ok, false, `refusal: ${test.resource}`);
  assert.deepEqual(balances(game, player), before, `atomic refusal: ${test.resource}`);
  assert.equal(game.getFactionEconomy(player).reservePool, 10000);
  assert.equal(game.units.length, unitsBefore);
}

setBalances(game, player, { gold: 1000, ore: 100, goods: 100, food: 100 });
setReserve(game, player, 0);
const beforeManpowerFailure = balances(game, player);
assert.equal(game.tryRecruitUnit(factory, 'infantry').ok, false);
assert.deepEqual(balances(game, player), beforeManpowerFailure);

factory.buildings.push('barracks');
setReserve(game, player);
const discounted = game.tryRecruitUnit(factory, 'armored');
assert.equal(discounted.ok, true);
assert.equal(discounted.cost, 60);
assert.equal(game.playerGold, 940);

const buildCity = addCity(game);
setBalances(game, player, { gold: 500, ore: 0, goods: 0, food: 0 });
assert.equal(game.tryBuild('market', buildCity).ok, true);
assert.equal(game.playerGold, 0);
assert.deepEqual(buildCity.buildings, ['market']);
const province = { id: 1, owner: player, resources: ['fertile'], buildings: [] };
assert.equal(game.tryBuild('farm', province).ok, false);
assert.equal(game.playerGold, 0);
assert.deepEqual(province.buildings, []);

const upgradeCity = addCity(game);
setBalances(game, player, { gold: 45, ore: 0, goods: 0, food: 0 });
const upgraded = game.tryUpgradeCity(upgradeCity);
assert.equal(upgraded.ok, true);
assert.equal(upgraded.cost, 45);
assert.equal(upgradeCity.level, 2);
assert.equal(game.playerGold, 0);

const airfield = addCity(game, 'airfield');
setBalances(game, player, { gold: 60, ore: 0, goods: 0, food: 0 });
assert.equal(game.tryUpgradeCity(airfield).ok, true);
assert.equal(airfield.level, 2);
assert.equal(game.playerGold, 15);

const aiFactory = addCity(game, 'factory', ai);
game.cheats.controlBothSides = true;
setBalances(game, ai, { gold: 100, ore: 20, goods: 20, food: 20 });
setReserve(game, ai);
assert.equal(game.tryRecruitUnit(aiFactory, 'armored').ok, true);
assert.deepEqual(balances(game, ai), { gold: 30, ore: 10, goods: 5, food: 20 });
assert.equal(game.getFactionEconomy(ai).reservePool, 9600);

game.cheats.infiniteResources = true;
setBalances(game, player, { gold: 0, ore: 0, goods: 0, food: 0 });
setReserve(game, player, 0);
const infinite = game.tryRecruitUnit(factory, 'armored');
assert.equal(infinite.ok, true);
assert.deepEqual(balances(game, player), { gold: 0, ore: 0, goods: 0, food: 0 });
assert.equal(game.getFactionEconomy(player).reservePool, 0);
assert.equal(game.resources.spend(ai, { gold: 999, ore: 999 }).ok, true);
assert.deepEqual(balances(game, ai), { gold: 30, ore: 10, goods: 5, food: 20 });

console.log('ResourceManager tests: all assertions passed');
