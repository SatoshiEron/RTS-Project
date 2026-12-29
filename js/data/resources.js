export const RESOURCE_DEFINITIONS = {
  gold: { name: 'Золото', icon: '💰' },
  ore: { name: 'Руда', icon: '🪨' },
  goods: { name: 'Продукция', icon: '📦' },
  food: { name: 'Еда', icon: '🌾' },
  oil: { name: 'Нефть', icon: '🛢️' },
  coal: { name: 'Уголь', icon: '⚫' },
  timber: { name: 'Древесина', icon: '🪵' },
  natural_gas: { name: 'Природный газ', icon: '🔥' },
  fish: { name: 'Рыба', icon: '🐟' },
};

export const FACTORY_RECIPES = [
  { inputs: { ore: 2, coal: 1 }, output: { goods: 4 } },
  { inputs: { oil: 2 }, output: { goods: 3 } },
  { inputs: { timber: 2 }, output: { goods: 2 } },
];
