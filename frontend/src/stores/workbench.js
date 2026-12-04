import { defineStore } from 'pinia'
import queryDefaults from '../../../config/query-defaults.json' with { type: 'json' }
import { currentAlgorithms, historyAlgorithms } from '../domain/algorithms.js'
import { forecastSnapshotId, snapshotId, snapshotIndex } from '../domain/timeline.js'

export const DEFAULT_DATASET_ID = 'ethereum-eth'
let nextAnalysisRunId = 0

function historyForms() {
  const window = { start_snapshot_id: '', end_snapshot_id: '' }
  return {
    historical_core: { ...window, k: null },
    temporal_core: { ...window, k: null },
    burst: { ...window, account: '', l: null, delta: null },
    periodic: { ...window, account: '', k: null, epsilon: null },
    durable: { ...window, account: '', k: null },
    frequency: { ...window, k: null, t: null, f: null },
  }
}

function currentForms() {
  return {
    parallel: { account: '', k: null },
    tccs: { account: '', k: undefined, start_snapshot_id: '' },
    pkmc: {},
  }
}

function futureForm() {
  return { account: '', k: null, threshold: 0.5, horizon: null }
}

function queryAccount(account, state) {
  return state.literalAccountIds ? account : account.trim()
}

function initialState(datasetId = DEFAULT_DATASET_ID, observedUntil = 'S12', updated = false, resliced = false) {
  const presentIndex = snapshotIndex(observedUntil)
  return {
    datasetId,
    observedUntil,
    literalAccountIds: updated || !queryDefaults[datasetId],
    timeIndex: null,
    historyStartIndex: resliced ? Math.max(0, presentIndex - 11) : 0,
    historyEndIndex: presentIndex - 1,
    historyRangeBeforeRun: null,
    pattern: Object.keys(historyAlgorithms)[0],
    historyDrafts: historyForms(),
    historySubmitted: historyForms(),
    currentAlgorithm: Object.keys(currentAlgorithms)[0],
    currentDrafts: currentForms(),
    currentSubmitted: currentForms(),
    analysisRunId: null,
    querySelection: '',
    graphLocation: null,
    historySelection: '',
    currentAnchor: '',
    historyAnchor: '',
    futureDraft: futureForm(),
    futureSubmitted: futureForm(),
    metric: 'auto',
  }
}

export const useWorkbenchStore = defineStore('workbench', {
  state: () => ({ ...initialState(), datasetId: null }),
  getters: {
    presentIndex: state => snapshotIndex(state.observedUntil),
    anomalyAccount: function (state) {
      const location = state.graphLocation
      return location?.source === 'anomaly' ? location.accountId : ''
    },
    stage: function (state) {
      if (state.timeIndex === null) return null
      if (state.timeIndex < this.presentIndex) return 'history'
      if (state.timeIndex === this.presentIndex) return 'present'
      return 'future'
    },
    historyRange: function (state) {
      return {
        start_snapshot_id: snapshotId(state.historyStartIndex),
        end_snapshot_id: snapshotId(state.historyEndIndex),
      }
    },
    historyRangeLabel: function () {
      return `${this.historyRange.start_snapshot_id}—${this.historyRange.end_snapshot_id}`
    },
    historyDraft: function (state) {
      return state.historyDrafts[state.pattern]
    },
    historyUsesAccount: function (state) {
      return 'account' in state.historyDrafts[state.pattern]
    },
    historyResultWindow: state => historyAlgorithms[state.pattern].resultWindow,
    viewingSubmittedHistoryWindow: function () {
      const { start_snapshot_id, end_snapshot_id } = this.historyParameters
      return this.historyRange.start_snapshot_id === start_snapshot_id &&
        this.historyRange.end_snapshot_id === end_snapshot_id
    },
    historyDraftParameters: function (state) {
      const parameters = { ...state.historyDrafts[state.pattern] }
      if ('account' in parameters)
        parameters.account = queryAccount(parameters.account, state)
      return parameters
    },
    historyParameters: function (state) {
      return {
        pattern: state.pattern,
        ...state.historySubmitted[state.pattern],
      }
    },
    hasPendingHistoryParameters: function (state) {
      return (
        JSON.stringify(this.historyDraftParameters) !==
        JSON.stringify(state.historySubmitted[state.pattern])
      )
    },
    historySearchLength: function () {
      const { start_snapshot_id: start, end_snapshot_id: end } = this.historyDraft
      return start && end ? snapshotIndex(end) - snapshotIndex(start) + 1 : 0
    },
    validHistoryParameters: function (state) {
      const parameters = this.historyDraftParameters
      if (this.historySearchLength < 1) return false
      if ('account' in parameters && !parameters.account.trim()) return false
      if (state.pattern === 'burst')
        return (
          Number.isInteger(parameters.l) &&
          parameters.l >= 2 &&
          parameters.l <= this.historySearchLength &&
          Number.isFinite(parameters.delta) &&
          parameters.delta > 0
        )
      if (!Number.isInteger(parameters.k) || parameters.k < 1) return false
      if (state.pattern === 'frequency')
        return (
          Number.isInteger(parameters.t) &&
          parameters.t >= 1 &&
          parameters.t <= this.historySearchLength &&
          Number.isFinite(parameters.f) &&
          parameters.f >= 0 &&
          parameters.f <= 1
        )
      return (
        state.pattern !== 'periodic' ||
        (Number.isFinite(parameters.epsilon) &&
          parameters.epsilon >= 0 &&
          parameters.epsilon <= 1)
      )
    },
    draft: function (state) {
      return state.currentDrafts[state.currentAlgorithm]
    },
    submitted: function (state) {
      return state.currentSubmitted[state.currentAlgorithm]
    },
    draftParameters: function () {
      const parameters = { ...this.draft }
      if ('account' in parameters)
        parameters.account = queryAccount(parameters.account, this)
      return parameters
    },
    currentParameters: function (state) {
      if (state.currentAlgorithm === 'pkmc')
        return { snapshot_id: state.observedUntil, algorithm: 'pkmc' }
      if (state.currentAlgorithm === 'tccs')
        return { ...this.submitted, algorithm: 'tccs' }
      return this.submitted
    },
    currentWindowLabel: function () {
      const start = this.submitted.start_snapshot_id
      return start ? `${start}—${this.observedUntil}` : ''
    },
    hasPendingParameters: function () {
      return (
        JSON.stringify(this.draftParameters) !== JSON.stringify(this.submitted)
      )
    },
    futureDraftParameters: function (state) {
      return { ...state.futureDraft, account: queryAccount(state.futureDraft.account, state) }
    },
    futureSnapshotId: function (state) {
      return state.futureSubmitted.horizon ? forecastSnapshotId(state.observedUntil, state.futureSubmitted.horizon) : ''
    },
    futureParameters: function (state) {
      return {
        ...state.futureSubmitted,
        threshold: state.futureDraft.threshold,
      }
    },
    validFutureParameters: function () {
      const { account, k, horizon, threshold } = this.futureDraftParameters
      return !!account.trim() && Number.isInteger(k) && k >= 0 && k <= 10000 &&
        Number.isInteger(horizon) && Number.isFinite(threshold) && threshold >= 0 && threshold <= 1
    },
    hasPendingFutureParameters: function (state) {
      const { account, k, threshold, horizon } = this.futureDraftParameters
      return account !== state.futureSubmitted.account ||
        k !== state.futureSubmitted.k ||
        horizon !== state.futureSubmitted.horizon ||
        (!state.analysisRunId && threshold !== state.futureSubmitted.threshold)
    },
  },
  actions: {
    clearAnalysis: function () {
      this.analysisRunId = null
      this.historyRangeBeforeRun = null
      this.querySelection = ''
      this.historySelection = ''
      this.graphLocation = null
    },
    resetAnalysis: function () {
      if (!this.analysisRunId) return
      const range = this.historyRangeBeforeRun
      this.clearAnalysis()
      if (range) this.selectHistoryRange(...range)
    },
    beginAnalysis: function () {
      this.clearAnalysis()
      this.analysisRunId = ++nextAnalysisRunId
    },
    selectAlgorithm: function (field, algorithm) {
      if (this[field] === algorithm) return
      this.clearAnalysis()
      this[field] = algorithm
    },
    selectDataset: function (dataset, resliced = false) {
      this.$patch(initialState(dataset.dataset_id, dataset.observed_until, dataset.has_demo_updates, resliced))
    },
    selectTime: function (index) {
      const timeIndex = Math.max(0, Math.min(this.presentIndex + 1, Math.round(index)))
      if (timeIndex < this.presentIndex) {
        this.selectHistoryRange(this.historyStartIndex, timeIndex)
      } else {
        if (timeIndex !== this.timeIndex) this.clearAnalysis()
        this.timeIndex = timeIndex
      }
    },
    selectHistoryRange: function (start, end, { fromResult = false } = {}) {
      const historyEndIndex = Math.max(0, Math.min(this.presentIndex - 1, Math.round(end)))
      const historyStartIndex = Math.max(0, Math.min(historyEndIndex, Math.round(start)))
      if (this.stage !== 'history') this.clearAnalysis()
      if (this.historyRangeBeforeRun && !fromResult)
        this.historyRangeBeforeRun = [historyStartIndex, historyEndIndex]
      if (this.historyResultWindow && (
        historyStartIndex !== this.historyStartIndex || historyEndIndex !== this.historyEndIndex
      )) this.historySelection = ''
      this.$patch({ historyStartIndex, historyEndIndex, timeIndex: historyEndIndex })
    },
    commitQuery: function () {
      this.currentSubmitted[this.currentAlgorithm] = this.draftParameters
      this.beginAnalysis()
    },
    commitHistory: function () {
      const previousRange = [this.historyStartIndex, this.historyEndIndex]
      const parameters = this.historyDraftParameters
      this.historySubmitted[this.pattern] = parameters
      this.selectHistoryRange(
        snapshotIndex(parameters.start_snapshot_id),
        snapshotIndex(parameters.end_snapshot_id),
      )
      this.beginAnalysis()
      this.historyRangeBeforeRun = previousRange
    },
    commitFuture: function () {
      this.futureSubmitted = this.futureDraftParameters
      this.beginAnalysis()
    },
    selectCurrent: function (structure, { explicit = true } = {}) {
      this.querySelection = structure.membership_hash
      if (explicit) this.graphLocation = null
      if (!structure.members.includes(this.currentAnchor))
        this.currentAnchor = structure.members[0] || ''
    },
    focusAccount: function (account) {
      if (!this.stage) return
      this.graphLocation = null
      if (this.stage === 'history') {
        this.historyAnchor = account
        if (this.historyUsesAccount)
          this.historyDrafts[this.pattern].account = account
      } else if (this.stage === 'future') this.futureDraft.account = account
      else {
        this.currentAnchor = account
        if ('account' in this.draft) this.draft.account = account
      }
    },
  },
})
