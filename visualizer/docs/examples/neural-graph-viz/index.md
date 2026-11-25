---
layout: page
sidebar: false
aside: false
title: Golden Neural WebGPU Graph Studio
---

<script setup>
import NeuralGraphVizMount from '../../.vitepress/components/NeuralGraphVizMount.vue'
</script>

<div style="max-width: 1520px; margin: 0 auto; padding: 8px 14px 28px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/neural-graph-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Architecture Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      100% pure-integer WebGPU compute engine (i32/u32, zero f32) &middot; Drag compute nodes &middot; Switch ReLU Cone, Golden Softmax, or Golden Sigmoid at every activation site
    </span>
  </div>
  <NeuralGraphVizMount />
</div>
