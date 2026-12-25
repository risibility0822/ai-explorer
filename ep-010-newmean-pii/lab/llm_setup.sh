#!/bin/bash
# 沙盒裡編 llama.cpp、下載兩個小語言模型（用來量「AI 會不會把代號抄壞」）
cd /work && mkdir -p llm && cd llm
(curl -sfL -o lfm3.gguf https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/main/LFM3-1.7B-Q4_K_M.gguf) &
(curl -sfL -o qwen35.gguf https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf) &
[ -d llama.cpp ] || git clone -q --depth=1 https://github.com/ggml-org/llama.cpp
cd llama.cpp && git log -1 --format='%H %cd' > ../llama.commit
cmake -B build -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF > ../cmake.log 2>&1 || tail -20 ../cmake.log
cmake --build build --target llama-server -j3 > ../build.log 2>&1 || tail -20 ../build.log
wait
ls -la /work/llm build/bin | head -30
cat ../llama.commit
