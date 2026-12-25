#!/bin/bash
# 沙盒映像沒有 cmake：用 PyPI 的 cmake 編 llama-server（llm_setup.sh 已經抓好原始碼）
set -e
cd /work/llm
[ -d cmk ] || python3 -m venv cmk
cmk/bin/pip -q install cmake ninja
export PATH=/work/llm/cmk/bin:$PATH
cd llama.cpp
cmake -G Ninja -B build -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DGGML_NATIVE=ON > ../cmake.log 2>&1 || (tail -20 ../cmake.log; exit 1)
cmake --build build --target llama-server -j4 > ../build.log 2>&1 || (tail -30 ../build.log; exit 1)
ls -la build/bin | head
