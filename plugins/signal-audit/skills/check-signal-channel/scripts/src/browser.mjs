/**
 * Browser-safe entry: everything except the Node feeds and file cache.
 * Pass your own `fetchCandles` to runAuditCore.
 */
export { parseCallsCsv, parseCsvRows } from './parse-csv.mjs';
export { parseTelegramExport, parseSignalText, flattenText } from './parse-telegram.mjs';
export { buildCall, normaliseSide } from './calls.mjs';
export { resolveSymbol, cleanTicker } from './symbols.mjs';
export { resolveCall } from './resolve.mjs';
export { scorecard } from './score.mjs';
export { edgeTest, edgeSentence } from './edge.mjs';
export { runAuditCore, hashCalls } from './core.mjs';
export { renderText, renderHtml, renderBadge, redFlags, verdict, noStopNote, explainLines, rangeLine, unscoredNote, VS_ZERO, EDITS_UNMARKED } from './report.mjs';
export { DEFAULT_ROUND_TRIP_COST_PCT, roundTripCostPct } from './costs.mjs';
export { estimateBasis, mergeResolutions, shiftCandles } from './basis.mjs';
export { parsePrice, parseTime } from './numbers.mjs';
export { demoCandles, demoTelegramExport } from './demo.mjs';
export { parseTelegramHtmlExport, isTelegramHtmlExport, sortExportPages } from './export-html.mjs';
export { channelFromInput, parseTmePage, mergeTmePages, readPublicChannel } from './tme.mjs';
export { newLedger, readLedger, updateLedger, describeLevels, messageIdOf, LEDGER_VERSION } from './watch.mjs';
export { randomEntries, randomSentence } from './random.mjs';
export { briefAudit, briefStatus, ifMissingWereLosses, MIN_SCORED } from './brief.mjs';
