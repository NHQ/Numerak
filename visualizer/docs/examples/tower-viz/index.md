---
layout: page
sidebar: false
aside: false
title: Superpower Tower G-Adic & φ-Adic v₃ Viewer
---

<script setup>
import TowerAdicMount from '../../.vitepress/components/TowerAdicMount.vue'
</script>

<div style="max-width: 1660px; margin: 0 auto; padding: 6px 14px 20px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/tower-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Read Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      Endless 360&deg; dials (Shift = 10&times;, double-click to type) &middot; Click <strong>⧉ Float</strong> to hover controls over the grid
    </span>
  </div>
  <TowerAdicMount />
</div>
