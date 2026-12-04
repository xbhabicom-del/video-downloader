# Video Downloader — Oracle Cloud Always Free deploy

Why Oracle: Render's free shared IP is rate-limited/blocked by
YouTube (HTTP 429 on every route) and TikTok ("Your IP address is
blocked") — proven in Render's own logs, Dec 2026. No extractor
trick fixes a blocked IP. Oracle's Always Free VPS gives this app
its **own IP address**, which is the actual fix. It costs $0 and
does not sleep like Render free.

What you get, free forever (Oracle's Always Free tier, checked
Dec 2026 — Oracle cut this in June 2026, so older guides saying
4 OCPU / 24 GB are wrong):
- 1 ARM instance, `VM.Standard.A1.Flex`, **2 OCPU + 12 GB RAM**
  (1,500 OCPU-hours + 9,000 GB-hours/month — exactly one
  2-OCPU/12-GB instance running all month)
- **200 GB** block + boot storage total, **10 TB** outbound
  transfer/month
- A card is required to sign up (identity check). On an
  un-upgraded account Oracle cannot charge the card.

## 1. Create the account and the instance

1. Sign up at https://cloud.oracle.com (email + card). Pick the
   **home region once — it can never be changed**. Closest to
   Bangladesh with usually the best A1 capacity: **Singapore
   (`ap-singapore-1`)**; Mumbai (`ap-mumbai-1`) is the fallback.
   If instance creation says "Out of capacity", try another
   availability domain in the same region, or try again later —
   A1 capacity comes and goes.
2. Console → Compute → Instances → Create instance.
   - Image: **Canonical Ubuntu 24.04** (login user is `ubuntu`).
   - Shape: Change shape → Ampere → **VM.Standard.A1.Flex**
     (marked Always Free) → **2 OCPU, 12 GB memory**.
   - Boot volume: leave the default (**50 GB** — it counts
     toward the 200 GB total).
   - Networking: keep the default VCN, **assign a public IPv4
     address**.
   - SSH keys: generate a key pair, **download the private key
     and keep it safe** — Oracle never shows it again, and
     without it you cannot log in.
3. Note the instance's **public IP** from the instance page.

## 2. Open the port (two firewalls — both are needed)

Oracle blocks traffic twice: once at the cloud network, once on
the instance itself.

Cloud network (Console → Networking → Virtual Cloud Networks →
your VCN → Security Lists → Default Security List → Add Ingress
Rule): `Source 0.0.0.0/0`, `Destination Port Range 80`,
`Protocol TCP`. (Add `443` the same way later, when you add
HTTPS.)

Instance firewall (SSH in first — see step 3):

```sh
sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
sudo apt-get install -y iptables-persistent   # saves the rule across reboots
```

## 3. SSH in and install Docker

```sh
ssh -i <your-private-key-file> ubuntu@<public-ip>
sudo apt update && sudo apt install -y docker.io git
sudo usermod -aG docker ubuntu
sudo systemctl enable docker
# log out and back in so the docker group applies (or run: newgrp docker)
docker --version
```

## 4. Clone, build, run

The Dockerfile already works on ARM: the base image
(`oven/bun:1.4-slim`) is multi-arch and every package in it
(python3, ffmpeg, nodejs, yt-dlp via pip) has an ARM build. The
build takes a few minutes on 2 OCPU — that is normal.

```sh
git clone https://github.com/xbhabicom-del/video-downloader.git
cd video-downloader
docker build -t video-downloader .
docker run -d --name vd --restart unless-stopped -p 80:3000 \
  -e ADMIN_PASSWORD='choose-a-strong-password-here' \
  -v vd-data:/app/data video-downloader
```

Notes:
- The container listens on port **3000** (`PORT=3000` in the
  Dockerfile); `-p 80:3000` puts the site on plain
  `http://<public-ip>/` with no port number in the URL.
- `-v vd-data:/app/data` is a named Docker volume: settings, the
  admin password and the database survive container restarts
  (unlike Render's free disk, which wipes on every restart).
  Setting `ADMIN_PASSWORD` as well means the admin password is
  correct even if the volume is ever lost.
- `--restart unless-stopped` brings the container back after a
  reboot, and `systemctl enable docker` brings Docker back too.

## 5. Verify it works

```sh
docker logs -f vd
```

You must see both lines (proving the tools the lookups depend
on actually run on this host):

```
[server] yt-dlp: /usr/local/bin/yt-dlp version 2026.11.23
[server] Video Downloader listening on http://0.0.0.0:3000
```

Then `curl http://localhost/healthz` must print `ok`, and
`http://<public-ip>/` must open the site. Paste a YouTube link
— on this IP the lookup should succeed (this is the test that
fails on Render).

## 6. Keep it alive (it does not sleep)

Unlike Render free, this instance runs 24/7 and never sleeps —
there is no 15-minute idle wake-up delay. Two honest risks:
- Oracle may reclaim **idle** Always Free instances. Real
  lookups and downloads count as use; a free UptimeRobot
  monitor pinging `http://<public-ip>/healthz` every 5 minutes
  also keeps traffic flowing.
- If you stop the instance, it may not restart while the region
  is out of A1 capacity. Avoid stopping it.

## 7. Updating later

```sh
cd video-downloader
git pull
docker build -t video-downloader .
docker stop vd && docker rm vd
docker run -d --name vd --restart unless-stopped -p 80:3000 \
  -e ADMIN_PASSWORD='choose-a-strong-password-here' \
  -v vd-data:/app/data video-downloader
```

The `vd-data` volume keeps your settings and admin password.
Rebuilding also picks up the latest yt-dlp (it is installed at
build time, so a rebuild is how it gets updated).

## 8. Your own domain + HTTPS (later, optional)

Point the domain's A record at the public IP, then put Caddy
in front of the container — one reverse proxy that fetches and
renews the HTTPS certificate by itself:

```sh
sudo apt install -y caddy
# /etc/caddy/Caddyfile:
#   yourdomain.com {
#     reverse_proxy localhost:3000
#   }
sudo systemctl reload caddy
```

Then open port 443 in both firewalls (step 2) the same way as
port 80. The PWA needs no change — it works automatically on
whatever domain the site runs on.

## Staying free — the limits that matter

- Never create a second A1 instance or raise this one above
  2 OCPU / 12 GB: the free allowance is tenancy-wide, and
  going over it disables the instances (Oracle deletes them
  after 30 days unless you upgrade).
- Keep total storage under 200 GB (the 50 GB boot volume +
  the Docker volume + the image).
- The $300 trial credit (first 30 days, select countries) is
  separate from Always Free — do not spend it; nothing in this
  guide needs it.
