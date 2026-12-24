#!/bin/bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"
mkdir -p pkg

echo "-> [1/2] Building Native Multi-Core core::simd Node-API addon (.node) + benchmark..."
if [[ "$(uname -s)" == "Darwin" ]]; then
  RUSTC_BOOTSTRAP=1 RUSTFLAGS="-C target-cpu=native -C link-arg=-undefined -C link-arg=dynamic_lookup" \
    cargo build --release --features napi --lib
  cp target/release/libnumerak_cpu_simd.dylib pkg/numerak_cpu_simd.node
else
  RUSTC_BOOTSTRAP=1 RUSTFLAGS="-C target-cpu=native" \
    cargo build --release --features napi --lib
  cp target/release/libnumerak_cpu_simd.so pkg/numerak_cpu_simd.node
fi

RUSTC_BOOTSTRAP=1 RUSTFLAGS="-C target-cpu=native" cargo build --release --bin numerak-simd-bench --bin numerak-diamond-io

echo "-> [2/2] Building #![no_std] wasm32-unknown-unknown +simd128 binary (.wasm, 100% offline)..."
SYSROOT="$(rustc --print sysroot)"
RUST_LIB_SRC="${SYSROOT}/lib/rustlib/src/rust/library"
WASM_LINKER=""
if command -v wasm-ld >/dev/null 2>&1; then
  WASM_LINKER="$(command -v wasm-ld)"
else
  FOUND_LLD="$(find "${HOME}/.rustup/toolchains" -name rust-lld 2>/dev/null | head -n 1 || true)"
  if [[ -n "$FOUND_LLD" ]]; then
    WASM_LINKER="$FOUND_LLD"
  fi
fi

if [[ -n "$WASM_LINKER" && -f "${RUST_LIB_SRC}/core/src/lib.rs" ]]; then
  WASM_DEPS="target/wasm32-offline-deps"
  mkdir -p "$WASM_DEPS"

  if [[ ! -f "${WASM_DEPS}/libcore.rlib" ]]; then
    echo "   Compiling offline libcore.rlib for wasm32-unknown-unknown +simd128..."
    RUSTC_BOOTSTRAP=1 rustc \
      --crate-name core \
      --crate-type rlib \
      --edition 2024 \
      --target wasm32-unknown-unknown \
      -C opt-level=3 \
      -C target-feature=+simd128 \
      -C panic=abort \
      --cap-lints allow \
      -o "${WASM_DEPS}/libcore.rlib" \
      "${RUST_LIB_SRC}/core/src/lib.rs"
  fi

  if [[ ! -f "${WASM_DEPS}/libcompiler_builtins.rlib" ]]; then
    echo "   Compiling offline libcompiler_builtins.rlib for wasm32-unknown-unknown +simd128..."
    RUSTC_BOOTSTRAP=1 rustc \
      --crate-name compiler_builtins \
      --crate-type rlib \
      --edition 2024 \
      --target wasm32-unknown-unknown \
      -C opt-level=3 \
      -C target-feature=+simd128 \
      -C panic=abort \
      --cfg 'feature="compiler-builtins"' \
      --cfg 'feature="mem"' \
      --cfg 'feature="rustc-dep-of-std"' \
      --extern "core=${WASM_DEPS}/libcore.rlib" \
      --cap-lints allow \
      -o "${WASM_DEPS}/libcompiler_builtins.rlib" \
      "${RUST_LIB_SRC}/compiler-builtins/compiler-builtins/src/lib.rs"
  fi

  LINKER_FLAGS=()
  if [[ "$(basename "$WASM_LINKER")" == "rust-lld" ]]; then
    LINKER_FLAGS+=(-C "linker=${WASM_LINKER}" -C "linker-flavor=wasm-ld")
  else
    LINKER_FLAGS+=(-C "linker=${WASM_LINKER}")
  fi

  echo "   Compiling & linking pkg/numerak_cpu_simd.wasm (+simd128, LTO, strip)..."
  RUSTC_BOOTSTRAP=1 rustc \
    --crate-name numerak_cpu_simd \
    --crate-type cdylib \
    --edition 2021 \
    --target wasm32-unknown-unknown \
    -C opt-level=3 \
    -C lto=fat \
    -C codegen-units=1 \
    -C panic=abort \
    -C strip=symbols \
    -C target-feature=+simd128 \
    "${LINKER_FLAGS[@]}" \
    --extern "core=${WASM_DEPS}/libcore.rlib" \
    --extern "compiler_builtins=${WASM_DEPS}/libcompiler_builtins.rlib" \
    -L "dependency=${WASM_DEPS}" \
    -o pkg/numerak_cpu_simd.wasm \
    src/lib.rs

  ls -lh pkg/numerak_cpu_simd.node pkg/numerak_cpu_simd.wasm
else
  echo "WARNING: No wasm linker or rust-src found; skipped .wasm build."
  ls -lh pkg/numerak_cpu_simd.node
fi
