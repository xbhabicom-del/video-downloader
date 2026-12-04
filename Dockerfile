# Video Downloader — standalone image (Bun + yt-dlp + ffmpeg).
FROM oven/bun:1.3-slim

# yt-dlp (pip) + curl_cffi (the platform scrapers import it) +
# ffmpeg + node (yt-dlp --js-runtimes node) + curl.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    python3 python3-pip ffmpeg nodejs curl ca-certificates \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp curl_cffi \
  && yt-dlp --version \
  && python3 -c "import curl_cffi; print('curl_cffi ok')" \
  && ffmpeg -version | head -1 \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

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
