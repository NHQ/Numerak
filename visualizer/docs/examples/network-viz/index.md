---
layout: page
sidebar: false
aside: false
title: Golden KAN Network Visualizer
---

<script setup>
import GoldenKanVisualizer from '../../.vitepress/components/GoldenKanVisualizer.vue'
</script>

<div style="max-width: 1580px; margin: 0 auto; padding: 14px 24px 32px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.84rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/network-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Read Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.78rem; color: var(--vp-c-text-2);">
      Hover or focus any <strong>?</strong> icon for mathematical &amp; architectural notes
    </span>
  </div>
  <GoldenKanVisualizer />
</div>
