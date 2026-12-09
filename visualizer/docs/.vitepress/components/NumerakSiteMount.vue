<template>
  <div ref="mountEl" class="numerak-site-vue-host"></div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import '../../../react-apps/numerak-site/src/index.css'

const mountEl = ref(null)
let reactRoot = null

onMounted(async () => {
  if (!mountEl.value) return
  const [ReactMod, ReactDOMClient, AppMod] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('../../../react-apps/numerak-site/src/App.jsx'),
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
.numerak-site-vue-host {
  min-block-size: 100dvb;
}
</style>
