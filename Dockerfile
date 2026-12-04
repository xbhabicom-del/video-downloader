# Video Downloader — standalone image (Bun + yt-dlp + ffmpeg).
FROM oven/bun:1.4-slim

# yt-dlp (pip) + curl_cffi (the platform scrapers import it) +
# ffmpeg + curl. Node is NOT installed from apt here (Debian's
# nodejs is v18 — too old for the PO-token server, which needs
# Node >= 22); Node 22 comes from the official tarball below.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    python3 python3-pip ffmpeg curl ca-certificates git \
    build-essential libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp curl_cffi bgutil-ytdlp-pot-provider==2.0.2 \
  && yt-dlp --version \
  && python3 -c "import curl_cffi; print('curl_cffi ok')" \
  && ffmpeg -version | head -1 \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# Node.js 22 (latest v22.x) — required by the bgutil PO-token
# server (Node >= 22) and the EJS challenge solver. Installed
# from the official tarball into /usr/local/bin.
RUN NODE_TGZ=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/ | grep -oE 'node-v22[0-9.]+-linux-x64\.tar\.xz' | head -1) \
  && curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/latest-v22.x/${NODE_TGZ}" \
  && mkdir -p /usr/local/lib/nodejs \
  && tar -xJf /tmp/node.tar.xz -C /usr/local/lib/nodejs --strip-components=1 \
  && ln -sf /usr/local/lib/nodejs/bin/node /usr/local/bin/node \
  && ln -sf /usr/local/lib/nodejs/bin/npm /usr/local/bin/npm \
  && ln -sf /usr/local/lib/nodejs/bin/npx /usr/local/bin/npx \
  && rm /tmp/node.tar.xz \
  && node --version && npm --version

# bgutil PO-token server (pinned 2.0.2, matching the pip plugin
# above): clones the upstream repo, compiles the TypeScript
# server, and leaves it at /opt/pot-server/server/build/main.js.
# The Bun server starts it at boot on 127.0.0.1:4416 (see
# server/src/privileged.ts). The canvas package needs the Cairo /
# Pango dev libs installed above (it falls back to compiling from
# source when no prebuilt binary matches the Node version).
RUN git clone -q --single-branch --branch 2.0.2 https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git /opt/pot-server \
  && cd /opt/pot-server/server && npm ci --no-audit --no-fund && npx tsc \
  && ls build/main.js && node -e "console.log('pot-server build ok')"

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
