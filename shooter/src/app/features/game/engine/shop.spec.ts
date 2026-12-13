import { describe, expect, it } from 'vitest';
import { canBuy, SHOP_ITEMS, shopView } from './shop';

describe('Morelli & Sons (spec 0023)', () => {
  it('sells what he can afford, and the knuckles only once', () => {
    const knuckles = SHOP_ITEMS.findIndex((it) => it.goods.kind === 'knuckles');
    expect(canBuy(0, SHOP_ITEMS[0].price, false)).toBe(true);
    expect(canBuy(0, SHOP_ITEMS[0].price - 1, false)).toBe(false);
    expect(canBuy(knuckles, 999, true)).toBe(false);
    expect(canBuy(99, 999, false)).toBe(false);
    const view = shopView(5, true, 'hi');
    expect(view.items[knuckles].owned).toBe(true);
    expect(view.items.every((it) => !it.affordable || it.price <= 5)).toBe(true);
  });
});
