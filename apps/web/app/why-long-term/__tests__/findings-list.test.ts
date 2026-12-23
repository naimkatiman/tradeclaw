import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('@/app/components/navbar', () => ({ Navbar: () => null }));

import WhyLongTermPage from '../page';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('why-long-term findings list', () => {
  const html = renderToStaticMarkup(createElement(WhyLongTermPage));
  const list = html.match(/<nav aria-label="Findings on this page"[\s\S]*?<\/nav>/)?.[0] ?? '';
  const body = html.replace(list, '');

  it('does not lead with the disputed DALBAR figure, and keeps its section and caveat', () => {
    expect(list).not.toBe('');
    expect(list).not.toContain('848bp');
    expect(list).not.toContain('the-behavior-gap');
    expect(text(body)).toContain('848bp');
    expect(text(body)).toContain('do not lead with it');
  });

  it('gives every other finding in full, word for word as in its section', () => {
    const items = [...list.matchAll(/<span[^>]*>([^<]*)<\/span><span[^>]*>([^<]*)<\/span>/g)];
    expect(items.map(([, figure]) => figure)).toEqual(['89.5%', '−6.5pp', '74–89%', '$34.1M']);
    for (const [, , finding] of items) {
      expect(finding.endsWith('.')).toBe(true);
      expect(body).toContain(`>${finding}</p>`);
    }
  });
});
