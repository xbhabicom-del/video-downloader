#!/usr/bin/env bash
# Video Downloader — Oracle Cloud Always Free setup.
#
# Installs the standalone Video Downloader on a fresh Ubuntu
# 22.04/24.04 ARM VM (Oracle Ampere A1: 2 OCPU / 12 GB) and runs it
# as a systemd service on port 3000.
#
#   curl -fsSL https://raw.githubusercontent.com/xbhabicom-del/video-downloader/main/oracle-setup.sh -o oracle-setup.sh
#   sudo bash oracle-setup.sh
#
# Idempotent: safe to re-run. It pulls the latest code, rebuilds
# what changed, and restarts the service. Nothing in this script
# creates an Oracle account or VM — do that first (see
# oracle-README.md).
#
# Runtime this installs (mirrors the Dockerfile exactly):
#   Bun >= 1.4, Node 22, Python 3 + yt-dlp + curl_cffi +
#   bgutil-ytdlp-pot-provider==2.0.2, ffmpeg, Deno 2.9.8, git,
#   build tools + Cairo/Pango dev libs (for the bgutil server's
#   canvas dependency).

set -euo pipefail

# --- tunables (override with env vars, e.g. PORT=8080 sudo bash oracle-setup.sh) ---
APP_DIR="${APP_DIR:-/opt/video-downloader}"
DATA_DIR="${DATA_DIR:-/var/lib/video-downloader}"
PORT="${PORT:-3000}"
BRANCH="${BRANCH:-main}"
REPO="https://github.com/xbhabicom-del/video-downloader"
POT_DIR="/opt/pot-server"
BGUTIL_VERSION="2.0.2"
DENO_VERSION="2.9.8"
NODE_SERIES="latest-v22.x"
SERVICE_USER="vd"
ENV_FILE="/etc/video-downloader.env"

log() { echo "[setup] $*"; }

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Run as root: sudo bash oracle-setup.sh" >&2
  exit 1
fi

# --- 1. System packages -------------------------------------------------
log "Installing system packages (python3, ffmpeg, git, build tools, Cairo/Pango)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends \
  python3 python3-pip ffmpeg curl ca-certificates git unzip \
  build-essential libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev
apt-get clean

# pip: Ubuntu 24.04 (PEP 668) needs --break-system-packages; 22.04's
# pip does not know the flag, so only add it when supported.
PIP_FLAGS=()
if pip3 install --help 2>/dev/null | grep -q -- "--break-system-packages"; then
  PIP_FLAGS+=(--break-system-packages)
fi
log "Installing yt-dlp + curl_cffi + bgutil plugin..."
pip3 install --no-cache-dir "${PIP_FLAGS[@]}" \
  yt-dlp curl_cffi "bgutil-ytdlp-pot-provider==${BGUTIL_VERSION}"
yt-dlp --version
python3 -c "import curl_cffi; print('curl_cffi ok')"
ffmpeg -version 2>/dev/null | head -1

# --- 2. CPU arch (Ampere = aarch64; x86_64 also works) ------------------
ARCH="$(uname -m)"
case "$ARCH" in
  aarch64) NODE_ARCH="arm64"; BUN_ARCH="aarch64"; DENO_ARCH="aarch64-unknown-linux-gnu" ;;
  x86_64)  NODE_ARCH="x64";   BUN_ARCH="x64";     DENO_ARCH="x86_64-unknown-linux-gnu" ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

# --- 3. Node 22 (official tarball; apt's node is too old) ---------------
NODE_TGZ="$(curl -fsSL "https://nodejs.org/dist/${NODE_SERIES}/" \
  | grep -oE "node-v22[0-9.]+-linux-${NODE_ARCH}\\.tar\\.xz" | head -1)"
if [[ -z "$NODE_TGZ" ]]; then
  echo "Could not find a Node 22 tarball for $NODE_ARCH" >&2; exit 1
fi
log "Installing Node 22 ($NODE_TGZ)..."
curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/${NODE_SERIES}/${NODE_TGZ}"
rm -rf /usr/local/lib/nodejs
mkdir -p /usr/local/lib/nodejs
tar -xJf /tmp/node.tar.xz -C /usr/local/lib/nodejs --strip-components=1
rm /tmp/node.tar.xz
ln -sf /usr/local/lib/nodejs/bin/node /usr/local/bin/node
ln -sf /usr/local/lib/nodejs/bin/npm /usr/local/bin/npm
ln -sf /usr/local/lib/nodejs/bin/npx /usr/local/bin/npx
node --version
npm --version

# --- 4. Deno 2.9.8 (yt-dlp's JS runtime for n-challenge solving) ---------
# Deno is what yt-dlp looks for first. Python's zipfile does NOT
# preserve the executable bit, so chmod +x is required.
if ! deno --version 2>/dev/null | grep -q "${DENO_VERSION}"; then
  log "Installing Deno ${DENO_VERSION}..."
  curl -fsSL -o /tmp/deno.zip \
    "https://github.com/denoland/deno/releases/download/v${DENO_VERSION}/deno-${DENO_ARCH}.zip"
  python3 -c "import zipfile; zipfile.ZipFile('/tmp/deno.zip').extractall('/usr/local/bin')"
  rm /tmp/deno.zip
  chmod +x /usr/local/bin/deno
fi
deno --version

# --- 5. Bun >= 1.4 (system-wide, so the service user can run it) -------
# Installed from the pinned release zip (no install script needed).
BUN_VERSION="1.4.0"
need_bun() {
  local v
  v="$(bun --version 2>/dev/null || echo 0)"
  # true when installed version is older than the pinned one (or bun missing)
  [[ "$(printf "${BUN_VERSION}\n%s\n" "$v" | sort -V | head -n1)" != "${BUN_VERSION}" ]]
}
if need_bun; then
  log "Installing Bun ${BUN_VERSION}..."
  curl -fsSL -o /tmp/bun.zip \
    "https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/bun-linux-${BUN_ARCH}.zip"
  rm -rf /tmp/bun-extract
  python3 -c "import zipfile; zipfile.ZipFile('/tmp/bun.zip').extractall('/tmp/bun-extract')"
  cp "/tmp/bun-extract/bun-linux-${BUN_ARCH}/bun" /usr/local/bin/bun
  chmod +x /usr/local/bin/bun
  rm -rf /tmp/bun.zip /tmp/bun-extract
fi
bun --version

# --- 6. Service user + data dir -----------------------------------------
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi
mkdir -p "$DATA_DIR" "$APP_DIR"
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"

# --- 7. App code: clone on first run, fast-forward update afterwards ----
if [[ -d "$APP_DIR/.git" ]]; then
  log "Updating app code in $APP_DIR..."
  git -C "$APP_DIR" fetch --quiet origin
  git -C "$APP_DIR" reset --quiet --hard "origin/${BRANCH}"
else
  log "Cloning app code into $APP_DIR..."
  rm -rf "$APP_DIR"
  git clone --quiet --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

# --- 8. bgutil PO-token server (cloned + built once, rebuilt on change) --
# The Bun server starts this at boot on 127.0.0.1:4416 (see
# server/src/privileged.ts); it mints YouTube proof-of-origin tokens.
POT_CHANGED=0
if [[ -d "$POT_DIR/.git" ]]; then
  BEFORE="$(git -C "$POT_DIR" rev-parse HEAD)"
  git -C "$POT_DIR" fetch --quiet --tags origin
  git -C "$POT_DIR" checkout --quiet "tags/${BGUTIL_VERSION}"
  AFTER="$(git -C "$POT_DIR" rev-parse HEAD)"
  [[ "$BEFORE" != "$AFTER" ]] && POT_CHANGED=1
elif [[ -d "$POT_DIR" ]]; then
  log "Pot-server dir exists but is not a git repo, re-cloning..."
  rm -rf "$POT_DIR"
  git clone -q --single-branch --branch "$BGUTIL_VERSION" \
    https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git "$POT_DIR"
  POT_CHANGED=1
else
  log "Cloning bgutil PO-token server..."
  git clone -q --single-branch --branch "$BGUTIL_VERSION" \
    https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git "$POT_DIR"
  POT_CHANGED=1
fi
if [[ "$POT_CHANGED" -eq 1 || ! -f "$POT_DIR/server/build/main.js" ]]; then
  log "Building bgutil PO-token server..."
  (cd "$POT_DIR/server" && npm ci --no-audit --no-fund && npx tsc && ls build/main.js)
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$POT_DIR"

# --- 9. App dependencies + client build (as the service user) -----------
log "Installing app dependencies and building the client..."
runuser -u "$SERVICE_USER" -- bash -lc \
  "cd '$APP_DIR' && bun install --frozen-lockfile && bun run build:client"
[[ -f "$APP_DIR/client/dist/index.html" ]] || {
  echo "Client build failed: $APP_DIR/client/dist/index.html missing" >&2
  exit 1
}

# --- 10. Admin password (created once, kept across re-runs) -------------
FIRST_RUN=0
if [[ ! -f "$ENV_FILE" ]]; then
  ADMIN_PASSWORD="$(python3 -c "import secrets; print(secrets.token_hex(12))")"
  printf 'ADMIN_PASSWORD=%s\n' "$ADMIN_PASSWORD" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  FIRST_RUN=1
else
  ADMIN_PASSWORD=""
fi

# --- 11. systemd service --------------------------------------------------
log "Writing systemd service..."
{
  echo "[Unit]"
  echo "Description=Video Downloader (Bun + yt-dlp)"
  echo "After=network-online.target"
  echo "Wants=network-online.target"
  echo ""
  echo "[Service]"
  echo "Type=simple"
  echo "User=${SERVICE_USER}"
  echo "Group=${SERVICE_USER}"
  echo "WorkingDirectory=${APP_DIR}"
  echo "EnvironmentFile=-${ENV_FILE}"
  echo "Environment=PORT=${PORT}"
  echo "Environment=DATA_DIR=${DATA_DIR}"
  echo "Environment=POT_SERVER_DIR=/opt/pot-server/server"
  echo "Environment=PATH=/usr/local/bin:/usr/bin:/bin"
  echo "ExecStart=/usr/local/bin/bun run server/src/index.ts"
  echo "Restart=always"
  echo "RestartSec=5"
  echo "StandardOutput=journal"
  echo "StandardError=journal"
  echo ""
  echo "[Install]"
  echo "WantedBy=multi-user.target"
} > /etc/systemd/system/video-downloader.service
systemctl daemon-reload
systemctl enable --quiet video-downloader.service
systemctl restart video-downloader.service

# --- 12. VM firewall: open the port if ufw is active ----------------------
# (The OCI console security list must ALSO allow it — see oracle-README.md.)
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  log "Opening port ${PORT} in ufw..."
  ufw allow "${PORT}/tcp" >/dev/null
fi

# --- 13. Health check + summary -------------------------------------------
HEALTHY=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
    HEALTHY=1
    break
  fi
  sleep 2
done

PUBLIC_IP="$(curl -fsS --max-time 10 http://169.254.169.254/opc/v1/vnics/ 2>/dev/null \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print(d[0].get('publicIp','') if d else '')" 2>/dev/null || true)"
if [[ -z "$PUBLIC_IP" ]]; then
  PUBLIC_IP="$(curl -fsS --max-time 10 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true)"
fi
if [[ -z "$PUBLIC_IP" ]]; then
  PUBLIC_IP="$(hostname -I | awk '{print $1}')"
fi

echo
echo "================ Video Downloader ================"
if [[ "$HEALTHY" -eq 1 ]]; then
  echo "Status: RUNNING  (systemctl status video-downloader)"
else
  echo "Status: NOT RESPONDING yet — check: journalctl -u video-downloader -f"
fi
echo "Site:  http://${PUBLIC_IP}:${PORT}"
echo "Admin: http://${PUBLIC_IP}:${PORT}/admin"
if [[ "$FIRST_RUN" -eq 1 ]]; then
  echo "Admin password (first run only — save it!): ${ADMIN_PASSWORD}"
  echo "  (also stored in ${ENV_FILE}, root-only)"
fi
echo "Logs:    journalctl -u video-downloader -f"
echo "Update:  re-run this script (sudo bash oracle-setup.sh)"
echo "=================================================="
echo "NOTE: if the site does not open from your phone, the OCI"
echo "security list is still blocking port ${PORT} — add an ingress"
echo "rule for TCP ${PORT} from 0.0.0.0/0 (see oracle-README.md)."
