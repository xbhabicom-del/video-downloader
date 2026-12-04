# Video Downloader — Oracle Cloud Always Free

Run the standalone Video Downloader on a **free-forever** Oracle VM
instead of (or next to) Render. One script installs everything and
starts the site as a service. Nothing here touches the Render
deployment — that keeps running as it is.

Why Oracle: the VM is a real computer with **its own public IP**
(2 OCPU / 12 GB RAM, free forever), it **never sleeps** like
Render's free tier, and a dedicated IP is much less likely to be
bot-blocked than Render's shared IPs. It is not a guarantee — see
"Honest limits" below.

## 0. Before you start

- An **Oracle Cloud account**. Signup needs a **card for identity
  verification** — Oracle puts a small temporary hold on it
  (usually about $1, released). Always Free resources themselves
  cost **$0**.
- An **SSH key pair** on your computer (the VM has no password
  login). If you don't have one: `ssh-keygen -t ed25519` and use
  the `.pub` file when creating the VM. Never share the private key.
- These two files must be in the GitHub repo first
  (`oracle-setup.sh`, `oracle-README.md`) — they are pushed with
  the rest of the code. If they are not in the repo yet, copy
  `oracle-setup.sh` to the VM with `scp` instead (see step 3,
  option B).

## 1. Create the Always Free VM

1. Sign in to Oracle Cloud, go to **Compute → Instances →
   Create instance**.
2. Name it e.g. `video-downloader`.
3. **Placement:** your home region (see the capacity note below).
4. **Image:** Canonical **Ubuntu 24.04** (22.04 also works).
   Make sure the image is the **aarch64 / ARM** one — it matches
   the Ampere shape.
5. **Shape:** click **Change shape → Ampere → VM.Standard.A1.Flex**,
   set **OCPU: 2**, **Memory: 12 GB**. This is the Always Free
   maximum for Ampere (2 OCPU / 12 GB total per account).
6. **Boot volume:** 50 GB is plenty (Always Free gives 200 GB
   total across instances).
7. **Networking:** make sure **"Assign a public IPv4 address"**
   is checked.
8. **SSH keys:** paste your **public** key
   (the contents of `id_ed25519.pub`).
9. Create, and wait until the instance state is **Running**.
   Note the **public IP** on the instance page.

> **"Out of capacity" for the Ampere shape?** This is normal —
> free ARM capacity runs out in busy regions. Retry later or at
> off-peak hours, or try another region. Note: the **home region
> is fixed when you sign up** and cannot be changed afterwards,
> so Always Free resources can only live there.

## 2. Open port 3000 in the security list

The VM's own firewall is not the only gate — Oracle's network
also blocks ports until you allow them:

1. **Networking → Virtual Cloud Networks →** your VCN →
   **Security Lists → Default Security List**.
2. **Add Ingress Rule:** Source `0.0.0.0/0`, IP Protocol **TCP**,
   Destination Port Range **`3000`**. (Add a second rule with
   source `::/0` if you want IPv6 too.)
3. Save. Without this rule the site will not open from your
   phone even when the service is running on the VM.

## 3. Run the installer

SSH into the VM (replace `<ip>` and the key path):

```sh
ssh -i ~/.ssh/id_ed25519 ubuntu@<ip>
```

**Option A — script is already in the GitHub repo:**

```sh
curl -fsSL https://raw.githubusercontent.com/xbhabicom-del/video-downloader/main/oracle-setup.sh -o oracle-setup.sh
sudo bash oracle-setup.sh
```

**Option B — copy it from this machine:**

```sh
# on your own computer:
scp oracle-setup.sh ubuntu@<ip>:~/
# then on the VM:
sudo bash ~/oracle-setup.sh
```

First run takes about **5–10 minutes**: it installs Bun 1.4,
Node 22, Python 3 + yt-dlp + curl_cffi + the bgutil PO-token
plugin, ffmpeg, Deno 2.9.8, clones the app into
`/opt/video-downloader`, builds the bgutil token server and the
React client, then starts the `video-downloader` service. At the
end it prints the site URL, the admin password (first run only —
**save it**), and the service status.

## 4. Open the site

```
http://<public-ip>:3000
Admin: http://<public-ip>:3000/admin
```

The admin password is printed once at the end of the first run.
It is also stored in `/etc/video-downloader.env` on the VM
(root-only, never in the repo). To change it later, edit that
file and run `sudo systemctl restart video-downloader` — or
change it from the Admin page itself.

## 5. Optional: your own domain + HTTPS

A raw `http://<ip>:3000` link works, but browsers only allow
"PWA install / Add to Home Screen" over **HTTPS**, so a domain
is worth it later:

1. Point an **A record** for your domain (or a subdomain) at the
   VM's public IP.
2. On the VM, install nginx as a reverse proxy:

```sh
sudo apt-get install -y nginx certbot python3-certbot-nginx
```

3. Create `/etc/nginx/sites-available/video-downloader`:

```nginx
server {
    listen 80;
    server_name your-domain.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

4. Enable it and get a free certificate:

```sh
sudo ln -s /etc/nginx/sites-available/video-downloader /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your-domain.com
```

After that the site is at `https://your-domain.com` (no `:3000`).
Also add ingress rules for ports **80 and 443** in the OCI
security list (step 2). This part has not been tested here yet —
it is the standard nginx + certbot flow.

## 6. Updating the site

Re-run the same script — it is idempotent (pulls the latest code,
rebuilds what changed, restarts the service):

```sh
sudo bash oracle-setup.sh
# or, if you used option A:
curl -fsSL https://raw.githubusercontent.com/xbhabicom-del/video-downloader/main/oracle-setup.sh -o oracle-setup.sh
sudo bash oracle-setup.sh
```

Useful commands on the VM:

```sh
systemctl status video-downloader   # is it running?
systemctl restart video-downloader  # restart after a change
journalctl -u video-downloader -f   # live logs
curl -s localhost:3000/healthz      # should print ok
```

## 7. Honest limits

- **Card for signup.** Verification hold only (usually ~$1,
  released). Always Free resources are $0 — but if you ever
  create a paid resource by accident, it bills. Check
  **Billing → Cost Analysis** after signup to confirm $0.
- **Ampere capacity.** Free ARM instances are often "out of
  capacity" in busy regions. Retry later or off-peak; the home
  region cannot be changed after signup.
- **Free-tier size.** 2 OCPU / 12 GB RAM and 200 GB boot volume
  total for Always Free. One VM of this size uses the whole
  Ampere allowance — that is fine, this site is the only thing
  on it.
- **The IP can still be blocked.** A dedicated Oracle IP has a
  much better reputation than Render's shared IPs, and the site
  still carries its free bypass stack (bgutil PO-token server,
  EJS solver, client rotation, IPv4 forcing, tikwm for TikTok).
  But YouTube/TikTok can flag **any** datacenter IP eventually —
  there is no permanent guarantee. If a platform starts blocking
  the VM's IP, the honest options are: wait and retry, or create
  a fresh VM (new IP) and re-run the script.
- **No sleep, but do check in.** Unlike Render free, the VM
  stays up 24/7 and is not deleted for being idle. Still, open
  the Oracle dashboard occasionally to confirm the instance is
  Running and the bill is $0.
- **Backups.** Settings and the admin password live in
  `/var/lib/video-downloader` (SQLite DB). If they matter to you,
  copy that folder off the VM now and then (`scp -r`).
- **PWA install needs HTTPS.** On the raw `http://<ip>:3000`
  address the browser will not offer a full install — use the
  domain + HTTPS steps in section 5 for that.
