---
layout: page
sidebar: false
aside: false
title: Golden-Gaussian Wire Codec & Volumetric Splat Renderer
---

<script setup>
import SplatVizMount from '../../.vitepress/components/SplatVizMount.vue'
</script>

<div style="max-width: 1480px; margin: 0 auto; padding: 8px 14px 24px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/splat-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Architecture Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      100% pure-integer WebGPU tile-sorted Golden-Gaussian splat &amp; volumetric renderer &middot; Drag to orbit, wheel to zoom into Subductive LOD
    </span>
  </div>
  <SplatVizMount />
</div>
