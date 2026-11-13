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

echo "Done!"
