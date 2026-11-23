---
layout: page
sidebar: false
aside: false
title: Golden Numerology WebGPU Raytracer
---

<script setup>
import RaytraceVizMount from '../../.vitepress/components/RaytraceVizMount.vue'
</script>

<div style="max-width: 1440px; margin: 0 auto; padding: 8px 14px 24px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/raytrace-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Architecture Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      100% pure-integer WebGPU compute shader (F_18 = 2584, 2×2 SSAA) &middot; Drag left/right to orbit, up/down or scroll to crane-zoom &middot; Click Benchmark for uncapped GPU FPS
    </span>
  </div>
  <RaytraceVizMount />
</div>
