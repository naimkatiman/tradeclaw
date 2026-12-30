import { getAllSymbols, getSymbolCategory, getSymbolConfig } from '../symbols.js';

describe('XNOUSD (Nano)', () => {
  it('is a listed crypto symbol', () => {
    expect(getAllSymbols()).toContain('XNOUSD');
    expect(getSymbolCategory('XNOUSD')).toBe('crypto');
    expect(getSymbolCategory('xnousd')).toBe('crypto');
  });

  it('has a pip finer than its price', () => {
    const cfg = getSymbolConfig('XNOUSD');
    expect(cfg?.name).toBe('Nano / US Dollar');
    expect(cfg!.pip).toBeLessThan(cfg!.basePrice / 1000);
  });
});
