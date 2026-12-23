import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getTrackRecordTranslations } from '../product-i18n/track-record';

function source(path: string): string {
  return readFileSync(resolve(__dirname, '../..', path), 'utf8');
}

describe('track-record evidence-surface separation', () => {
  it('keeps modeled equity widgets off the observed record', () => {
    const record = source('app/track-record/TrackRecordClient.tsx');

    expect(record).toContain('<EvidenceSurfaceNav active="record" />');
    expect(record).not.toContain('<EquityCurve');
    expect(record).not.toContain('<TrailingWeekBandCallout');
    expect(record).not.toContain('headlineCompoundedReturn');
    expect(record).not.toContain('headlineMaxDrawdown');
  });

  it('owns simulations on a distinct, directly linked study route', () => {
    const study = source('app/track-record/study/SignalStudyClient.tsx');
    const record = source('app/track-record/TrackRecordClient.tsx');
    const controls = source('app/track-record/evidence-controls.tsx');

    expect(study).toContain('<EvidenceSurfaceNav active="study" />');
    expect(study).toContain('<TrailingWeekBandCallout');
    expect(study).toContain('<EquityCurve');
    expect(study).toContain('period={period}');
    expect(study).not.toMatch(/period === ['"]7d['"][\s\S]*period === ['"]30d['"][\s\S]*['"]all['"]/);
    expect(study).toContain('const hasSizedStudy = Boolean(summary && summary.sizedTrades > 0)');
    expect(study).toContain("value={hasSizedStudy && summary ? signedPercent(language, summary.totalReturn) : '—'}");
    expect(record).toContain('<EvidenceSurfaceNav active="record" />');
    expect(controls).toContain("href: '/track-record/study'");
  });

  it('says what the headline figures leave out, between the figures and the risk note', () => {
    const record = source('app/track-record/TrackRecordClient.tsx');
    const disclosure = record.indexOf('{t.header.headlineDisclosure}');

    expect(disclosure).toBeGreaterThan(record.indexOf('label={t.header.priceMoveSum}'));
    expect(disclosure).toBeLessThan(record.indexOf('{t.header.riskBody}'));
    expect(record.split('t.header.headlineDisclosure')).toHaveLength(2);
  });

  it('keeps the loss tone on both sums and the 4h figures on phones', () => {
    const record = source('app/track-record/TrackRecordClient.tsx');

    expect(record).toContain('tone={toneOf(hasResolvedEvidence && stats ? stats.totalPnlPct : null)}');
    expect(record).toContain('tone={toneOf(hasResolvedEvidence && stats ? stats.streak : null)}');
    expect(record).toMatch(/<PhoneLine4h>\{asset\.hitRate4h > 0/);
    expect(record).toMatch(/<PhoneLine4h><span className=\{outcome4hCell\.className\}>\{outcome4hCell\.text\}/);
  });

  it.each([
    ['en', 'before sizing or costs'],
    ['es', 'antes del tamaño y los costes'],
    ['zh', '仓位和成本之前'],
    ['ms', 'sebelum saiz dan kos'],
    ['ar', 'قبل التحجيم والتكاليف'],
  ] as const)('labels the average price-move chart as before costs in %s', (locale, words) => {
    const copy = getTrackRecordTranslations(locale);
    const record = source('app/track-record/TrackRecordClient.tsx');

    expect(copy.stats.beforeSizingAndCosts.toLowerCase()).toBe(words);
    expect(copy.header.headlineDisclosure).toContain(words);
    expect(record).toContain('>{t.stats.beforeSizingAndCosts}</p>');
  });

  it('keeps each route metadata inside its own evidence boundary', () => {
    const recordPage = source('app/track-record/page.tsx');
    const studyPage = source('app/track-record/study/page.tsx');

    expect(recordPage).toMatch(/source-backed|OHLCV-resolved/i);
    expect(recordPage).not.toMatch(/sequential (equity )?simulation/i);
    expect(studyPage).toMatch(/hypothetical|modeled/i);
    expect(studyPage).toMatch(/not (?:the )?observed track record|not broker fills/i);
  });
});
