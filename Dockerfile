# Video Downloader — standalone image (Bun + yt-dlp + ffmpeg).
FROM oven/bun:1.4-slim

# yt-dlp (pip) + curl_cffi (the platform scrapers import it) +
# ffmpeg + node (a yt-dlp JS-runtime fallback) + curl.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    python3 python3-pip ffmpeg nodejs curl ca-certificates \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp curl_cffi \
  && yt-dlp --version \
  && python3 -c "import curl_cffi; print('curl_cffi ok')" \
  && ffmpeg -version | head -1 \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# Deno — yt-dlp's default JS runtime for n-challenge solving.
# The image already ships Node, but Render's logs proved yt-dlp
# found NO runtime there ("No supported JavaScript runtime could
# be found") — Deno is what yt-dlp looks for first when nothing is
# configured, and it is a single static binary. Pinned v2.9.8
# (verified 2026-12-04: yt-dlp accepts --js-runtimes deno:<path>
# and returns full formats). Arch-aware: x86_64 on Render,
# aarch64 on ARM hosts. NOTE: Python's zipfile does NOT preserve
# the executable bit, so the chmod +x is required — without it the
# binary exists but cannot run.
RUN ARCH=$(uname -m) && \
    if [ "$ARCH" = "aarch64" ]; then DENO_ARCH="aarch64-unknown-linux-gnu"; else DENO_ARCH="x86_64-unknown-linux-gnu"; fi && \
    curl -fsSL -o /tmp/deno.zip "https://github.com/denoland/deno/releases/download/v2.9.8/deno-${DENO_ARCH}.zip" && \
    python3 -c "import zipfile; zipfile.ZipFile('/tmp/deno.zip').extractall('/usr/local/bin')" && \
    rm /tmp/deno.zip && \
    chmod +x /usr/local/bin/deno && \
    deno --version

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build:client

ENV NODE_ENV=production
ENV DATA_DIR=/app/data
ENV PORT=3000
EXPOSE 3000
CMD ["bun", "run", "server/src/index.ts"]
