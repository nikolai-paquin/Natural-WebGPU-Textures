import { describe, expect, it } from 'vitest';
import { materialsDoc } from '../materials-doc.mjs';

describe('materialsDoc', () => {
  it('has a row for each material and a poster link', () => {
    const text = materialsDoc();
    expect(text).toContain('| Family | Name |');
    expect(text).toMatch(/\| fabric \| Linen \|/);
    expect(text).toContain('](../materials/fabric/linen/poster.webp)');
  });
});
