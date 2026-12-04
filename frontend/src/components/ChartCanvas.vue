<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useWorkbench } from '../composables/workbenchContext.js'

const props = defineProps({
  option: { type: Object, required: true },
  height: { type: Number, default: 150 },
  label: { type: String, required: true },
  interactive: { type: Boolean, default: false },
})
const emit = defineEmits(['select-index'])
const { viewLayout } = useWorkbench()
const container = ref(null)
let chart = null
let observer = null
let disposed = false
const failure = ref('')

function chartTheme() {
  const { fontFamily, fontSize } = getComputedStyle(container.value)
  const textStyle = { fontFamily, fontSize: Number.parseFloat(fontSize), fontWeight: 'normal' }
  return {
    textStyle,
    categoryAxis: { axisLabel: textStyle },
    valueAxis: { axisLabel: textStyle },
    tooltip: { textStyle, renderMode: 'html', confine: true, className: 'chart-tooltip' },
  }
}

function renderOption(option) {
  if (!chart) return
  const settings = { ...option }
  if (viewLayout.value === 'paper') {
    const color = getComputedStyle(container.value).getPropertyValue('--paper-text').trim()
    for (const key of ['xAxis', 'yAxis']) {
      const axis = option[key]
      if (axis) settings[key] = {
        ...axis,
        axisLabel: { ...axis.axisLabel, color },
        nameTextStyle: { ...axis.nameTextStyle, color },
      }
    }
    settings.tooltip = { ...option.tooltip, textStyle: { ...option.tooltip?.textStyle, color } }
    settings.series = option.series.map(series => series.label
      ? { ...series, label: { ...series.label, color } }
      : series)
  }
  if (typeof option.tooltip?.formatter === 'function') {
    settings.tooltip = {
      ...settings.tooltip,
      formatter(...args) {
        const text = option.tooltip.formatter(...args)
        if (typeof text !== 'string' || !text) return text
        const label = document.createElement('div')
        label.textContent = text
        label.style.whiteSpace = 'pre-wrap'
        return label
      },
    }
  }
  chart.setOption(settings, { notMerge: true })
}

onMounted(async function () {
  try {
    const { echarts } = await import('../charts/runtime.js')
    if (disposed) return
    chart = echarts.init(container.value, chartTheme(), { locale: 'EN' })
    renderOption(props.option)
    chart.getZr().on('click', function (event) {
      if (
        !props.interactive ||
        !chart.containPixel('grid', [event.offsetX, event.offsetY])
      )
        return
      const index = chart.convertFromPixel({ xAxisIndex: 0 }, event.offsetX)
      if (Number.isFinite(index)) emit('select-index', Math.round(index))
    })
    observer = new ResizeObserver(function () {
      chart?.resize()
    })
    observer.observe(container.value)
  } catch (error) {
    failure.value = `Could not load chart. ${error.message}`
  }
})
watch(viewLayout, () => {
  if (!chart) return
  chart.setTheme(chartTheme())
  renderOption(props.option)
}, { flush: 'post' })
watch(
  function () {
    return props.option
  },
  renderOption,
  { deep: true },
)
onBeforeUnmount(function () {
  disposed = true
  observer?.disconnect()
  chart?.dispose()
  chart = null
})
</script>

<template>
  <div v-if="failure" class="request-error" role="alert">{{ failure }}</div>
  <div
    v-else
    ref="container"
    class="chart-canvas"
    :style="{ height: `${height}px` }"
    role="img"
    :aria-label="label"
  ></div>
</template>
