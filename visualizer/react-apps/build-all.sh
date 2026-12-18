#!/bin/bash
set -e

echo "Building React Visualizations..."

# Get the directory of the script
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )"
cd "$DIR/.."

# Build network-viz
echo "-> Building network-viz"
npx vite build react-apps/network-viz --base=/examples/network-viz-app/ --outDir ../../docs/public/examples/network-viz-app --emptyOutDir

# Build adic-viz
echo "-> Building adic-viz"
npx vite build react-apps/adic-viz --base=/examples/adic-viz-app/ --outDir ../../docs/public/examples/adic-viz-app --emptyOutDir

# Build tower-viz
echo "-> Building tower-viz"
npx vite build react-apps/tower-viz --base=/examples/tower-viz-app/ --outDir ../../docs/public/examples/tower-viz-app --emptyOutDir

# Build boltzmann-viz
echo "-> Building boltzmann-viz"
npx vite build react-apps/boltzmann-viz --base=/examples/boltzmann-viz-app/ --outDir ../../docs/public/examples/boltzmann-viz-app --emptyOutDir

# Build csp-viz
echo "-> Building csp-viz"
npx vite build react-apps/csp-viz --base=/examples/csp-viz-app/ --outDir ../../docs/public/examples/csp-viz-app --emptyOutDir

# Build raytrace-viz
echo "-> Building raytrace-viz"
npx vite build react-apps/raytrace-viz --base=/examples/raytrace-viz-app/ --outDir ../../docs/public/examples/raytrace-viz-app --emptyOutDir

# Build splat-viz
echo "-> Building splat-viz"
npx vite build react-apps/splat-viz --base=/examples/splat-viz-app/ --outDir ../../docs/public/examples/splat-viz-app --emptyOutDir

# Build neural-graph-viz
echo "-> Building neural-graph-viz"
npx vite build react-apps/neural-graph-viz --base=/examples/neural-graph-viz-app/ --outDir ../../docs/public/examples/neural-graph-viz-app --emptyOutDir

# Build hypervisor-viz
echo "-> Building hypervisor-viz"
npx vite build react-apps/hypervisor-viz --base=/examples/hypervisor-viz-app/ --outDir ../../docs/public/examples/hypervisor-viz-app --emptyOutDir

# Build go-viz
echo "-> Building go-viz"
npx vite build react-apps/go-viz --base=/examples/go-viz-app/ --outDir ../../docs/public/examples/go-viz-app --emptyOutDir

# Build crypto-fhe-viz
echo "-> Building crypto-fhe-viz"
npx vite build react-apps/crypto-fhe-viz --base=/examples/crypto-fhe-viz-app/ --outDir ../../docs/public/examples/crypto-fhe-viz-app --emptyOutDir

# Build numerak-site
echo "-> Building numerak-site"
npx vite build react-apps/numerak-site --base=/examples/numerak-site-app/ --outDir ../../docs/public/examples/numerak-site-app --emptyOutDir

# Build polyhedra-viz
echo "-> Building polyhedra-viz"
npx vite build react-apps/polyhedra-viz --base=/examples/polyhedra-viz-app/ --outDir ../../docs/public/examples/polyhedra-viz-app --emptyOutDir

echo "Done."
