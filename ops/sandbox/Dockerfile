# AI 探索誌 沙盒映像：主角的程式碼、npm／pip 套件、模型權重、Demo 建置只在這裡跑（Colima profile ai-explorer）。
# `ai.py sandbox up`（preflight 會呼叫）在映像不存在或不是原生架構時，用 --platform linux/arm64 建置（M2；不寫死會被 DOCKER_DEFAULT_PLATFORM 變成 x86、整個沙盒被 qemu 模擬）。改了這個檔案要把 ai.py 的 BOX_IMAGE 版本號加一。
FROM mcr.microsoft.com/playwright:v1.66.0-noble
ENV DEBIAN_FRONTEND=noninteractive PIP_BREAK_SYSTEM_PACKAGES=1 PIP_DISABLE_PIP_VERSION_CHECK=1 \
    npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip python3-venv python3-dev build-essential git curl ca-certificates jq unzip xz-utils \
    && rm -rf /var/lib/apt/lists/*
# 沙盒裡也有 Playwright（Python）可以測 Demo；uv 用來快速裝 Python 套件
RUN python3 -m pip install --no-cache-dir playwright==1.66.0 pillow==11.3.0 uv==0.9.5
ENV AI_SANDBOX=1 HOME=/work/.home UV_BREAK_SYSTEM_PACKAGES=1 UV_LINK_MODE=copy
WORKDIR /work
