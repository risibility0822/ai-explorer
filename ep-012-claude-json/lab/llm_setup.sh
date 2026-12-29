#!/bin/bash
# 在沙盒裡編 llama.cpp 的 llama-server，並下載 Qwen3.5-2B 量化版（用來實測「格式有保證」時內容會不會編造）
set -e
grep -q nameserver /etc/resolv.conf || echo 'nameserver 1.1.1.1' > /etc/resolv.conf
cd /work
(curl -sfL --retry 3 -o qwen2b.gguf https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf) &
pip install -q cmake ninja
[ -d llama.cpp ] || git clone -q --depth=1 https://github.com/ggml-org/llama.cpp
cd llama.cpp
git log -1 --format='%H %cd' > /work/llama_commit.txt
cmake -G Ninja -B build -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF > /work/cmake.log 2>&1 || (tail -20 /work/cmake.log; exit 1)
cmake --build build --target llama-server -j 4 > /work/build.log 2>&1 || (tail -30 /work/build.log; exit 1)
wait
ls -l /work/qwen2b.gguf build/bin/llama-server
sha256sum /work/qwen2b.gguf
cat /work/llama_commit.txt
