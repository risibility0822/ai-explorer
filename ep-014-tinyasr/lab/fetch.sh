set -e
cd /work; rm -rf src/tinyasr; mkdir -p src m
( git clone -q --filter=blob:none --no-checkout https://github.com/dkaraush/tinyasr src/tinyasr; cd src/tinyasr
  git sparse-checkout set --no-cone '/*' '!/models' '!/checkpoints' '!/benchmark*'; git checkout -q main
  git log --format="%h %ad %an %s" --date=short > /work/log.txt; git log --format=%an | sort | uniq -c | sort -rn | head > /work/authors.txt; git tag > /work/tags.txt ) &
B=https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models
for f in zh.tzf.gz silero_vad.onnx.gz tinypar.tpar.gz; do curl -sSfL -o m/$f $B/$f & done
# FLEURS 中文（CC-BY 4.0）測試集
F=https://huggingface.co/datasets/google/fleurs/resolve/main/data/cmn_hans_cn
curl -sSfL -o m/fleurs-test.tsv $F/test.tsv &
curl -sSfL -o m/fleurs-test.tar.gz $F/audio/test.tar.gz &
wait; ls -la m src/tinyasr src/tinyasr/web; sha256sum m/*; wc -l log.txt; head -25 log.txt; cat authors.txt tags.txt; head -3 m/fleurs-test.tsv; which ffmpeg espeak-ng node cargo
