<template>
  <div ref="mountEl" class="numerak-site-vue-host"></div>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from '../../../react-apps/numerak-site/src/App.jsx'
import '../../../react-apps/numerak-site/src/index.css'

const props = defineProps({
  initialPage: {
    type: String,
    default: 'overview',
  },
})

const mountEl = ref(null)
let reactRoot = null

function renderReactApp() {
  if (!mountEl.value) return
  if (!reactRoot) {
    reactRoot = createRoot(mountEl.value)
  }
  reactRoot.render(React.createElement(App, { initialPage: props.initialPage }))
}

onMounted(() => {
  renderReactApp()
})

watch(
  () => props.initialPage,
  () => {
    renderReactApp()
  }
)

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
