---
layout: page
sidebar: false
aside: false
title: Pure-Golden Crypto & FHE Studio
---

<script setup>
import CryptoFheVizMount from '../../.vitepress/components/CryptoFheVizMount.vue'
</script>

<div style="max-width: 1520px; margin: 0 auto; padding: 8px 14px 28px;">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
    <span style="display: inline-flex; align-items: center; gap: 12px; font-size: 0.8rem;">
      <a href="/examples/index" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        &larr; Interactive Examples
      </a>
      <span style="color: var(--vp-c-divider);">|</span>
      <a href="/examples/crypto-fhe-viz/guide" style="color: var(--vp-c-brand-1); text-decoration: none; font-weight: 500;">
        Architecture Guide &rarr;
      </a>
    </span>
    <span style="font-size: 0.74rem; color: var(--vp-c-text-2);">
      <code>numerak/crypto-minimal</code> (29.1 KB JS) &amp; <code>numerak/fhe-minimal</code> (60.1 KB JS) &middot; Desktop JS/WebGPU Switch + QR Mobile Pure-JS Bootstrap
    </span>
  </div>
  <CryptoFheVizMount />
</div>
