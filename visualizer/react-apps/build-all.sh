#!/bin/bash
set -e

echo "Building React Visualizations..."

# Get the directory of the script
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )"
cd "$DIR/.."

# Build network-viz
echo "-> Building network-viz"
# Base path ensures assets load from /examples/network-viz/ rather than root /
npx vite build react-apps/network-viz --base=/examples/network-viz/ --outDir ../../docs/public/examples/network-viz --emptyOutDir

echo "Done!"
