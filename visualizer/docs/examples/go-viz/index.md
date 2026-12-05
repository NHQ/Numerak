---
layout: page
sidebar: false
aside: false
title: Golden QCSP & Multi-Scale Go Studio
---

<script setup>
import GoVizMount from '../../.vitepress/components/GoVizMount.vue'
</script>

<div style="max-width: 1520px; margin: 0 auto; padding: 8px 14px 28px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/go-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Architecture Guide &rarr;
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/csp-viz/" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Golden CSP Solver &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      Default <code>golden_go_qcsp_v1.json</code> (GPU Tiled 5x5 Adversarial QCSP) &middot; Switchable with Bidir DCA Transformer &amp; Golden GNN &middot; 5x5 / 9x9 / 13x13 / 19x19
    </span>
  </div>
  <GoVizMount />
</div>
