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
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
    <a href="/examples/index" style="font-size: 0.84rem; color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
      &larr; Back to Interactive Examples
    </a>
    <span style="font-size: 0.78rem; color: var(--vp-c-text-2);">
      Hover or focus any <strong>?</strong> icon for mathematical &amp; architectural notes
    </span>
  </div>
  <GoldenKanVisualizer />
</div>
