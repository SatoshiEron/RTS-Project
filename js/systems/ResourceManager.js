import { RESOURCE_DEFINITIONS } from '../data/resources.js';

const RESOURCE_FIELDS = {
  gold: { player: 'playerGold', ai: 'aiGold' },
  ore: { player: 'playerOre', ai: 'aiOre' },
  goods: { player: 'playerGoods', ai: 'aiGoods' },
  food: { player: 'playerFood', ai: 'aiFood' },
  oil: { player: 'playerOil', ai: 'aiOil' },
  coal: { player: 'playerCoal', ai: 'aiCoal' },
  timber: { player: 'playerTimber', ai: 'aiTimber' },
  natural_gas: { player: 'playerNaturalGas', ai: 'aiNaturalGas' },
  fish: { player: 'playerFish', ai: 'aiFish' },
};

export { RESOURCE_DEFINITIONS };

export default class ResourceManager {
  constructor(game) {
    this.game = game;
  }

  _field(factionId, resource) {
    const fields = RESOURCE_FIELDS[resource];
    if (!fields) return null;
    if (factionId === this.game.playerId) return fields.player;
    if (factionId === this.game.aiId) return fields.ai;
    return null;
  }

  _validateAmounts(amounts) {
    if (!amounts || typeof amounts !== 'object' || Array.isArray(amounts)) {
      return { ok: false, reason: 'invalid_amount' };
    }

    for (const [resource, amount] of Object.entries(amounts)) {
      if (!RESOURCE_FIELDS[resource]) {
        return { ok: false, reason: 'unknown_resource', resource };
      }
      if (!Number.isFinite(amount) || amount < 0) {
        return { ok: false, reason: 'invalid_amount', resource };
      }
    }

    return { ok: true };
  }

  get(factionId, resource) {
    const field = this._field(factionId, resource);
    return field ? (this.game[field] || 0) : 0;
  }

  getBalance(factionId, resources = null) {
    const selected = resources || Object.keys(RESOURCE_FIELDS);
    const balance = {};
    for (const resource of selected) {
      balance[resource] = this.get(factionId, resource);
    }
    return balance;
  }

  canAfford(factionId, costs) {
    const validation = this._validateAmounts(costs);
    const balance = this.getBalance(factionId);
    if (!validation.ok) return { ...validation, missing: {}, balance };

    for (const resource of Object.keys(costs)) {
      if (!this._field(factionId, resource)) {
        return { ok: false, reason: 'invalid_faction', missing: {}, balance };
      }
    }

    const missing = {};
    if (!this.game.cheats.infiniteResources) {
      for (const [resource, amount] of Object.entries(costs)) {
        const deficit = Math.max(0, amount - this.get(factionId, resource));
        if (deficit > 0) missing[resource] = deficit;
      }
    }

    const ok = Object.keys(missing).length === 0;
    return {
      ok,
      reason: ok ? null : 'insufficient_resources',
      missing,
      balance,
    };
  }

  spend(factionId, costs) {
    const check = this.canAfford(factionId, costs);
    if (!check.ok) return check;

    const spent = {};
    if (!this.game.cheats.infiniteResources) {
      for (const [resource, amount] of Object.entries(costs)) {
        const field = this._field(factionId, resource);
        this.game[field] -= amount;
        spent[resource] = amount;
      }
    }

    return {
      ok: true,
      reason: null,
      spent,
      balance: this.getBalance(factionId),
    };
  }

  add(factionId, amounts) {
    const validation = this._validateAmounts(amounts);
    const balance = this.getBalance(factionId);
    if (!validation.ok) return { ...validation, balance };

    for (const resource of Object.keys(amounts)) {
      if (!this._field(factionId, resource)) {
        return { ok: false, reason: 'invalid_faction', balance };
      }
    }

    for (const [resource, amount] of Object.entries(amounts)) {
      const field = this._field(factionId, resource);
      this.game[field] += amount;
    }

    return {
      ok: true,
      reason: null,
      added: { ...amounts },
      balance: this.getBalance(factionId),
    };
  }
}
