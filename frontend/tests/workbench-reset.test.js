import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPinia } from 'pinia'
import { useWorkbenchStore } from '../src/stores/workbench.js'

test('reset shows the observed graph and keeps edited current and future query parameters', () => {
  const store = useWorkbenchStore(createPinia())
  store.selectTime(store.presentIndex)
  Object.assign(store.draft, { account: 'E025', k: 2, start_snapshot_id: 'S12' })
  store.commitQuery()
  store.querySelection = 'selected'
  store.graphLocation = { accountId: 'E022', source: 'member' }
  store.draft.k = 3
  store.resetAnalysis()
  assert.equal(store.analysisRunId, null)
  assert.equal(store.graphLocation, null)
  assert.equal(store.querySelection, '')
  assert.deepEqual(store.draftParameters, { account: 'E025', k: 3, start_snapshot_id: 'S12' })
  store.commitQuery()
  assert.equal(store.currentParameters.k, 3)

  store.selectTime(store.presentIndex + 1)
  Object.assign(store.futureDraft, { account: 'E025', k: 2, threshold: 0.5, horizon: 1 })
  store.commitFuture()
  Object.assign(store.futureDraft, { horizon: 2, threshold: 0.6 })
  store.resetAnalysis()
  assert.equal(store.stage, 'future')
  assert.equal(store.analysisRunId, null)
  assert.deepEqual(store.futureDraftParameters, { account: 'E025', k: 2, threshold: 0.6, horizon: 2 })
  store.commitFuture()
  assert.deepEqual(store.futureParameters, store.futureDraftParameters)
})

test('history reset restores the displayed interval and keeps the mining form', () => {
  const store = useWorkbenchStore(createPinia())
  store.selectHistoryRange(0, 10)
  Object.assign(store.historyDraft, { start_snapshot_id: 'S03', end_snapshot_id: 'S08', k: 2 })
  store.commitHistory()
  store.selectHistoryRange(4, 5, { fromResult: true })
  store.historyDraft.k = 3
  store.resetAnalysis()
  assert.deepEqual(store.historyRange, { start_snapshot_id: 'S01', end_snapshot_id: 'S11' })
  assert.deepEqual(store.historyDraftParameters, { start_snapshot_id: 'S03', end_snapshot_id: 'S08', k: 3 })
  assert.equal(store.analysisRunId, null)

  store.commitHistory()
  store.selectHistoryRange(3, 3)
  store.selectHistoryRange(4, 5, { fromResult: true })
  store.resetAnalysis()
  assert.deepEqual(store.historyRange, { start_snapshot_id: 'S04', end_snapshot_id: 'S04' })
})
