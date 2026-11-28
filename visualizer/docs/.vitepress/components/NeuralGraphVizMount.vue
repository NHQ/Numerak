<template>
  <div ref="mountEl" class="neural-graph-viz-vue-host"></div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import '../../../react-apps/neural-graph-viz/src/index.css'

const mountEl = ref(null)
let reactRoot = null

onMounted(async () => {
  if (!mountEl.value) return
  const [ReactMod, ReactDOMClient, AppMod] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../../react-apps/neural-graph-viz/src/App.jsx'),
  ])
  const React = ReactMod.default || ReactMod
  const createRoot = ReactDOMClient.createRoot || ReactDOMClient.default?.createRoot
  const App = AppMod.default
  if (mountEl.value && createRoot) {
    reactRoot = createRoot(mountEl.value)
    reactRoot.render(React.createElement(App))
  }
})

onBeforeUnmount(() => {
  if (reactRoot) {
    reactRoot.unmount()
    reactRoot = null
  }
})
</script>

<style scoped>
.neural-graph-viz-vue-host {
  min-height: 760px;
}
</style>
