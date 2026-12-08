<template>
  <div class="toroidal-viz-frame-wrap">
    <div class="toroidal-viz-toolbar">
      <span>Stand-alone interactive app · WebGPU renders synced from <code>renders_v2/</code></span>
      <a href="/examples/toroidal-morphogenesis-viz-app/index.html" target="_blank" rel="noopener">
        Open Fullscreen &nearr;
      </a>
    </div>
    <iframe
      class="toroidal-viz-iframe"
      src="/examples/toroidal-morphogenesis-viz-app/index.html"
      title="Numerak Toroidal Botanical Morphogenesis Visualizer"
      loading="eager"
    />
  </div>
</template>

<style scoped>
.toroidal-viz-frame-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.toroidal-viz-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 0.78rem;
  color: var(--vp-c-text-2);
}

.toroidal-viz-toolbar a {
  color: var(--vp-c-brand-1);
  font-weight: 600;
  text-decoration: none;
}

.toroidal-viz-iframe {
  width: 100%;
  height: min(82dvh, 860px);
  min-height: 620px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: #070b12;
}
</style>
