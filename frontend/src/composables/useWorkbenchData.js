import { watch } from 'vue'
import { DEFAULT_DATASET_ID, useWorkbenchStore } from '../stores/workbench.js'
import queryDefaults from '../../../config/query-defaults.json' with { type: 'json' }
import { useAnomalyQuery } from './workbench/useAnomalyQuery.js'
import { useEvidenceQuery } from './workbench/useEvidenceQuery.js'
import { useLinkPrediction } from './workbench/useLinkPrediction.js'
import { useSnapshotQueries } from './workbench/useSnapshotQueries.js'
import { useStructureQueries } from './workbench/useStructureQueries.js'

export function useWorkbenchData(layout) {
  const store = useWorkbenchStore()
  const snapshots = useSnapshotQueries(store, layout)
  const { matchHistoryAccount, ...structures } = useStructureQueries(store, snapshots)
  const anomalies = useAnomalyQuery(store, snapshots, selectTime)
  const evidence = useEvidenceQuery(store, snapshots, structures.selected)
  const prediction = useLinkPrediction(store, snapshots)

  let paperQueryStarted = false
  watch([layout, snapshots.system.datasets, snapshots.context], ([mode, datasets, ctx]) => {
    if (mode !== 'paper') {
      paperQueryStarted = false
      return
    }
    if (paperQueryStarted) return
    const ethereum = datasets.find(item => item.dataset_id === DEFAULT_DATASET_ID)
    if (!ethereum) return
    if (ctx?.dataset_id !== ethereum.dataset_id || ctx.granularity !== 'weekly') {
      snapshots.selectDataset(ethereum)
      snapshots.selectGranularity('weekly')
      return
    }
    paperQueryStarted = true
    store.selectAlgorithm('pattern', 'periodic')
    Object.assign(store.historyDraft, queryDefaults[ethereum.dataset_id].periodic, {
      start_snapshot_id: 'S01', end_snapshot_id: 'S11',
    })
    store.historyAnchor = store.historyDraft.account
    store.commitHistory()
  }, { immediate: true })

  function prepareHistorySelection() {
    if (store.stage === 'history') return
    store.historyAnchor =
      store.stage === 'future' ? store.futureSubmitted.account : store.currentAnchor
  }

  function selectTime(index) {
    if (index < store.presentIndex) prepareHistorySelection()
    store.selectTime(index)
  }

  function selectHistoryRange(start, end) {
    prepareHistorySelection()
    store.selectHistoryRange(start, end)
  }

  function focusAccount(account) {
    store.focusAccount(account)
    if (store.stage === 'history') matchHistoryAccount(account)
  }

  return {
    store, ...snapshots, ...structures, ...anomalies, ...evidence, ...prediction,
    selectTime, selectHistoryRange, focusAccount,
  }
}
