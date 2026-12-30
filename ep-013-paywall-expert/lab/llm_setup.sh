#!/bin/bash
# 沙盒：抓 llama.cpp 官方 arm64 執行檔與 Qwen3.5-2B 量化版
set -e
grep -q nameserver /etc/resolv.conf || echo 'nameserver 1.1.1.1' > /etc/resolv.conf
cd /work; mkdir -p llama
curl -sfL --retry 3 -o qwen2b.gguf https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf &
curl -sfL --retry 3 https://github.com/ggml-org/llama.cpp/releases/download/b13810/llama-b13810-bin-ubuntu-arm64.tar.gz | tar xz --no-same-owner -C llama --strip-components=1
wait
ls -l qwen2b.gguf; sha256sum qwen2b.gguf; ls llama | head -40; ldd llama/llama-server | grep 'not found' || true; llama/llama-server --version 2>&1 | tail -3
