import { RESOURCE_DEFINITIONS, FACTORY_RECIPES } from '../data/resources.js';
import { BUILDINGS, getBuildingEffectsSum, provinceHasResource } from '../data/buildings.js';

export default class ProductionSystem {
  constructor(game) {
    this.game = game;
  }

  getFactionResourceFlow(factionId, apply = false) {
    const flow = {};
    const available = this.game.resources.getBalance(factionId);

    for (const resource of Object.keys(RESOURCE_DEFINITIONS)) {
      flow[resource] = { production: 0, consumption: 0, net: 0 };
    }

    const produce = (resource, amount) => {
      if (!flow[resource] || !Number.isFinite(amount) || amount <= 0) return;
      flow[resource].production += amount;
      available[resource] += amount;
    };

    for (const city of this.game.cities) {
      if (city.owner !== factionId) continue;
      const legacy = this.game.getCityResourceProduction(city);
      produce('gold', this.game.getCityIncome(city) * this.game.BALANCE.ECONOMY_TICK_DAYS);
      produce('gold', (legacy.gold || 0) * this.game.BALANCE.ECONOMY_TICK_DAYS);
      produce('ore', (legacy.ore || 0) * this.game.BALANCE.ECONOMY_TICK_DAYS);
      produce('food', (legacy.food || 0) * this.game.BALANCE.ECONOMY_TICK_DAYS);
    }

    for (const province of this.game.map.provinces || []) {
      if (province.owner !== factionId) continue;
      if (province.type !== 'water' && province.vertices?.length >= 3) {
        produce('gold', 5 * this.game.BALANCE.ECONOMY_TICK_DAYS);
      }
      for (const buildingId of province.buildings || []) {
        const building = BUILDINGS[buildingId];
        if (!building || (building.requires && !provinceHasResource(province, building.requires))) continue;
        const effects = this.getBuildingEffects(buildingId);
        if (!effects) continue;
        for (const resource of Object.keys(RESOURCE_DEFINITIONS)) {
          produce(resource, effects[`${resource}PerWeek`] || 0);
        }
      }
    }

    if (apply) {
      const extracted = {};
      for (const [resource, values] of Object.entries(flow)) {
        if (resource !== 'gold' && resource !== 'goods' && values.production > 0) {
          extracted[resource] = values.production;
        }
      }
      if (Object.keys(extracted).length > 0) this.game.resources.add(factionId, extracted);
    }

    for (const city of this.game.cities) {
      if (city.owner !== factionId) continue;
      let capacity = 0;
      if (city.type === 'factory') capacity += 2 * this.game.BALANCE.ECONOMY_TICK_DAYS;
      capacity += getBuildingEffectsSum(city, 'goodsPerWeek');

      for (const recipe of FACTORY_RECIPES) {
        if (capacity <= 0) break;
        const outputPerRun = recipe.output.goods;
        let runs = Math.floor(capacity / outputPerRun);
        for (const [resource, amount] of Object.entries(recipe.inputs)) {
          runs = Math.min(runs, Math.floor((available[resource] || 0) / amount));
        }
        if (runs <= 0) continue;

        for (const [resource, amount] of Object.entries(recipe.inputs)) {
          const consumed = amount * runs;
          flow[resource].consumption += consumed;
          available[resource] -= consumed;
          if (apply) this.game.resources.spend(factionId, { [resource]: consumed });
        }

        const produced = outputPerRun * runs;
        produce('goods', produced);
        capacity -= produced;
        if (apply) this.game.resources.add(factionId, { goods: produced });
      }
    }

    for (const unit of this.game.units) {
      if (unit.owner === factionId && unit.isAlive()) {
        flow.gold.consumption += this.game.BALANCE.ECONOMY_TICK_DAYS;
      }
    }

    for (const values of Object.values(flow)) {
      values.net = values.production - values.consumption;
    }
    return flow;
  }

  getBuildingEffects(buildingId) {
    const marker = { buildings: [buildingId] };
    const effects = {};
    for (const resource of Object.keys(RESOURCE_DEFINITIONS)) {
      const key = `${resource}PerWeek`;
      const value = getBuildingEffectsSum(marker, key);
      if (value) effects[key] = value;
    }
    return effects;
  }
}
