#!/usr/bin/env bash
set -euo pipefail

# Self-contained Tier-1 Diamond iO runner inside the crypto tree.
# Works from any current working directory:
#   bash crypto/diamond_io/run_tier1_proof.sh [L_BITS]
# Default: L_BITS=6 (64 domain inputs)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
CRATE_DIR="${REPO_ROOT}/native/numerak-cpu-simd"
BIN_PATH="${CRATE_DIR}/target/release/numerak-diamond-io"
L_BITS="${1:-6}"
OUT_DIR="${SCRIPT_DIR}/out"
OUT_DIO="${OUT_DIR}/tier1_L${L_BITS}.dio"

mkdir -p "${OUT_DIR}"

echo "[1/3] Building numerak-diamond-io release binary (if needed)..."
RUSTC_BOOTSTRAP=1 RUSTFLAGS="-C target-cpu=native" \
  cargo build --release --manifest-path "${CRATE_DIR}/Cargo.toml" --bin numerak-diamond-io

echo "[2/3] Generating Obf(P) -> ${OUT_DIO} and running Rust exhaustive verification..."
"${BIN_PATH}" --bits "${L_BITS}" --out "${OUT_DIO}"

echo "[3/3] Running independent zero-dependency Python/NumPy standard mod-q evaluator..."
python3 "${SCRIPT_DIR}/eval_diamond_io.py" "${OUT_DIO}"
