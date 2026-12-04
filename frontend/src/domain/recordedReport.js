import { analyze } from '../api/analysis.js'
import { forecastEvidence, structureEvidence } from './reportEvidence.js'

export function isRecordedReportContext(ctx) {
  return !ctx.pageLocal && ctx.dataset_id === 'ethereum-eth' && ctx.granularity === 'weekly' &&
    ctx.observed_until === 'S12' && ctx.observedEnd === '2015-12-28T00:00:00+00:00'
}

// The recording submits the forecast after raising the slider from 0.50 to 0.70.
export async function loadRecordedReport(context, signal) {
  const query = { account: 'E025', k: 2 }
  const target = { ...query, model: 'zebra', threshold: 0.7, horizon: 1 }
  const run = (path, params) => analyze(path, context, params, { signal })
  const [history, current, risk, future] = await Promise.all([
    run('/patterns/mine', { ...query, pattern: 'periodic', epsilon: 1, start_snapshot_id: 'S01', end_snapshot_id: 'S11' }),
    run('/queries/local-core', { ...query, algorithm: 'tccs', start_snapshot_id: 'S12' }),
    run('/anomalies/discover', { snapshot_id: 'S12', top_r: null }),
    run('/link-prediction/community', target),
  ])
  const historical = history.structures[0]
  const present = current.structures[0]
  const members = new Set(present?.members)
  const missing = historical?.members.filter(id => !members.has(id))
  const highest = risk.accounts.find(vertex => members.has(vertex.account_id))
  const exits = future.comparison?.exited
  if (historical?.members.length !== 23 || members.size !== 27 || missing?.length !== 1 ||
      missing[0] !== 'E031' || highest?.account_id !== 'E022' || highest.rank <= 10 ||
      future.members.length !== 26 || exits?.length !== 1 || exits[0] !== 'E069' ||
      future.comparison.added.length !== 0) {
    throw new Error('The current results differ from the recorded Ethereum example.')
  }
  return {
    slots: {
      history: structureEvidence(context, historical),
      current: structureEvidence(context, present, risk.model_version),
      future: forecastEvidence(context, future, target),
    },
    report: { content: [
      "**E025’s recurring community expanded in S12. Most of its current members are predicted to remain in S13.**",
      "- **History.** Across S01–S11, the same 23 vertices formed a periodic 2-core in S04–S05, S07–S08 and S10–S11. In each of those snapshots, every member had at least two neighbors inside the group. 〔H01〕",
      "- **Current.** The S12 community contains 27 vertices. It shares 22 with the periodic group, gains five and excludes one. E022 has the highest anomaly score among these 27 members, although every member ranks outside the global top ten. 〔C01〕〔C02〕",
      "- **Future.** At the submitted edge probability threshold of 0.70, Zebra predicts that 26 of the 27 current members will remain in S13. E069 is the only predicted exit, with no predicted additions. 〔P01〕",
    ].join('\n\n') },
    turns: [{
      question: "Were any members of the historical periodic community already missing from E025's community in week twelve?",
      answer: "**Yes. Only E031 was missing in S12.** Of the 23 members of E025’s historical periodic community, 22 were also in its S12 community. 〔H01〕〔C01〕",
    }],
  }
}
