# Numerak

Numerak is a revolutionary WebGPU-based execution environment designed for arbitrary precision arithmetic. Unlike standard GPU environments that are strictly limited to 32-bit or 64-bit floating point numbers, Numerak enables exact math on "astrolarge" numbers using dense Multi-Word Numbers and sparse Positional Bit Arrays.

## Documentation

The full documentation for Numerak's High-Level API, Engine Internals, and Theoretical Math has been migrated to a dedicated **VitePress** site.

To read the documentation locally:
```bash
cd visualizer
npm install
npm run docs:dev
```

Then open `http://localhost:5173` in your browser.

## Network Visualizations

The Numerak repository includes interactive React-based visualizations of the Megakernel graph (hosted inside the VitePress site). You can view them by clicking the **Network Viz** link in the VitePress navigation bar.
