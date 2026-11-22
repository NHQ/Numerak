---
layout: page
sidebar: false
aside: false
title: Golden State-Space Constraint Solver
---

<script setup>
import CspVizMount from '../../.vitepress/components/CspVizMount.vue'
</script>

<div style="max-width: 1440px; margin: 0 auto; padding: 8px 14px 24px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/csp-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Read Technical Whitepaper &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      Click any cell to edit &middot; Paste unseen puzzle strings &middot; Scale Sudoku up to B = 7 (49&times;49) &middot; Hover any <strong>?</strong> icon for explanations
    </span>
  </div>
  <CspVizMount />
</div>
