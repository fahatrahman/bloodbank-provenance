#!/usr/bin/env bash
# Blood Bank Provenance System - CSE464 Term Project
# deploy/server-setup.sh
# Runs ON the Azure server (Ubuntu 24.04), started by scripts/deploy-azure.ps1
# from the main PC. Safe to run again: every step checks what is already done.
#
#   1. 2 GB swap, Bangladesh time zone
#   2. Docker, Node.js 24, Caddy (web server that gets the https certificate)
#   3. Passwords: made HERE, once, kept in /etc/bloodbank/secrets (root only).
#      They never leave the server and are never in Git.
#   4. Oracle Database 23ai/26ai Free in a Docker container (data in a Docker
#      volume, so it survives restarts and redeploys)
#   5. The project's own scripts: 00_create_database_accounts.sql (once), install.sql
#      (first time, or with --reset-db)
#   6. Build the website + API, run it as a service (starts on boot)
#   7. Caddy: https://<domain> -> the app on 127.0.0.1:4500
#
# Usage:  bash server-setup.sh <domain> [--reset-db]
set -euo pipefail

DOMAIN="${1:?usage: server-setup.sh <domain> [--reset-db]}"
RESET_DB="${2:-}"
APP=/opt/bloodbank                    # the project files (copied by deploy-azure.ps1)
SECRETS=/etc/bloodbank/secrets
ORA=bb-oracle
IMAGE=container-registry.oracle.com/database/free:latest
say() { printf '\n\033[1;31m==> %s\033[0m\n' "$*"; }

# ------------------------------------------------------------------ 1. basics
if ! swapon --show | grep -q /swapfile; then
    say "Adding 2 GB swap"
    sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
    sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
sudo timedatectl set-timezone Asia/Dhaka
# BBR congestion control: the Bangladesh -> Azure route loses packets, and the
# default (cubic) then crawls (a 190 KB file took 21 s; with BBR about 1 s)
printf 'net.core.default_qdisc=fq\nnet.ipv4.tcp_congestion_control=bbr\nnet.ipv4.tcp_slow_start_after_idle=0\nnet.ipv4.tcp_mtu_probing=1\n' \
    | sudo tee /etc/sysctl.d/90-bloodbank-net.conf >/dev/null
sudo sysctl -q --system

# ------------------------------------------------------------------ 2. software
if ! command -v docker >/dev/null || ! command -v caddy >/dev/null; then
    say "Installing Docker and Caddy"
    sudo apt-get update -qq
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io caddy curl ca-certificates >/dev/null
    sudo systemctl enable --now docker
fi
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 24 ]; then
    say "Installing Node.js 24"
    curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - >/dev/null
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs >/dev/null
fi

# ------------------------------------------------------------------ 3. passwords
if ! sudo test -f "$SECRETS"; then
    say "Making the passwords for this server"
    gen() { printf 'Bb%s9' "$(head -c 64 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 18)"; }
    sudo mkdir -p /etc/bloodbank
    printf 'ORACLE_PWD=%s\nBLOODBANK_PASSWORD=%s\nBB_APP_PASSWORD=%s\nJWT_SECRET=%s%s\n' \
        "$(gen)" "$(gen)" "$(gen)" "$(gen)" "$(gen)" | sudo tee "$SECRETS" >/dev/null
    sudo chmod 600 "$SECRETS"
fi
# shellcheck disable=SC1090
eval "$(sudo cat "$SECRETS")"

# the app's settings files (in the project folder, not in Git)
printf 'BLOODBANK_PASSWORD=%s\nBB_APP_PASSWORD=%s\nDB_CONNECT_STRING=localhost:1521/freepdb1\n' \
    "$BLOODBANK_PASSWORD" "$BB_APP_PASSWORD" > "$APP/.env"
printf 'DB_USER=bb_app\nDB_PASSWORD=\nDB_CONNECT_STRING=localhost:1521/freepdb1\nJWT_SECRET=%s\nFRONTEND_URL=https://%s\nPORT=4500\n' \
    "$JWT_SECRET" "$DOMAIN" > "$APP/backend/.env"
chmod 600 "$APP/.env" "$APP/backend/.env"

# ------------------------------------------------------------------ 4. Oracle
chmod 777 "$APP/database"            # install.sql writes install.log there (container user 'oracle')
if ! sudo docker ps -a --format '{{.Names}}' | grep -qx "$ORA"; then
    say "Starting Oracle Database Free (the first start downloads it and takes 5-15 minutes)"
    sudo docker run -d --name "$ORA" --restart unless-stopped \
        -p 127.0.0.1:1521:1521 \
        -e ORACLE_PWD="$ORACLE_PWD" -e TZ=Asia/Dhaka \
        -v bb-oradata:/opt/oracle/oradata \
        -v "$APP":/repo \
        "$IMAGE" >/dev/null
fi
sudo docker start "$ORA" >/dev/null 2>&1 || true
say "Waiting for the database to be ready"
for i in $(seq 1 180); do
    state=$(sudo docker inspect -f '{{.State.Health.Status}}' "$ORA" 2>/dev/null || echo starting)
    [ "$state" = healthy ] && break
    sleep 10
done
[ "$state" = healthy ] || { echo "Oracle did not become ready. See: sudo docker logs $ORA"; exit 1; }
echo "Oracle is ready."

# sqlplus inside the container; the password goes in through stdin, not the command line
sql() { sudo docker exec -i -w /repo/database "$ORA" sqlplus -S -L /nolog; }

# ------------------------------------------------------------------ 5. database
has_user=$(printf 'CONNECT system/%s@//localhost:1521/FREEPDB1\nSET HEADING OFF FEEDBACK OFF PAGESIZE 0\nSELECT COUNT(*) FROM dba_users WHERE username = '"'"'BLOODBANK'"'"';\nEXIT\n' "$ORACLE_PWD" | sql | tr -dc '0-9')
if [ "$has_user" != "1" ]; then
    say "Creating the database accounts (00_create_database_accounts.sql)"
    # the script asks for two passwords with ACCEPT ... HIDE (keyboard only):
    # run a copy without those two lines and DEFINE the answers instead
    sed '/^ACCEPT /d' "$APP/database/setup/00_create_database_accounts.sql" > "$APP/database/setup/.00_auto.sql"
    printf 'CONNECT system/%s@//localhost:1521/FREEPDB1\nDEFINE bb_pwd = "%s"\nDEFINE app_pwd = "%s"\n@setup/.00_auto.sql\nEXIT\n' \
        "$ORACLE_PWD" "$BLOODBANK_PASSWORD" "$BB_APP_PASSWORD" | sql
    rm -f "$APP/database/setup/.00_auto.sql"
fi

tables=$(printf 'CONNECT bloodbank/%s@//localhost:1521/FREEPDB1\nSET HEADING OFF FEEDBACK OFF PAGESIZE 0\nSELECT COUNT(*) FROM user_tables;\nEXIT\n' "$BLOODBANK_PASSWORD" | sql | tr -dc '0-9')
if [ "$tables" = "0" ] || [ "$RESET_DB" = "--reset-db" ]; then
    say "Building the database (install.sql): tables, triggers, packages, sample data"
    printf 'CONNECT bloodbank/%s@//localhost:1521/FREEPDB1\n@uninstall.sql\n' "$BLOODBANK_PASSWORD" | sql >/dev/null || true
    printf 'CONNECT bloodbank/%s@//localhost:1521/FREEPDB1\n@install.sql\n' "$BLOODBANK_PASSWORD" | sql | \
        grep -E 'Tables|Triggers|Packages|INVALID|Audit chain|ORA-|SP2-' || true
else
    echo "Database already built ($tables tables): kept as it is. Use --reset-db to rebuild it."
fi

# ------------------------------------------------------------------ 6. the app
say "Building the website and the API"
cd "$APP"
npm ci --no-audit --no-fund --loglevel=error
npm run build >/dev/null

sudo tee /etc/systemd/system/bloodbank.service >/dev/null <<EOF
[Unit]
Description=Blood Bank Provenance System (website + API)
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$APP
Environment=NODE_ENV=production
ExecStart=/usr/bin/node backend/dist/index.js
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable bloodbank >/dev/null 2>&1
sudo systemctl restart bloodbank

# ------------------------------------------------------------------ 7. https
say "Setting up https://$DOMAIN"
printf '%s {\n    encode gzip\n    reverse_proxy 127.0.0.1:4500\n}\n' "$DOMAIN" | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy 2>/dev/null || sudo systemctl restart caddy

for i in $(seq 1 30); do
    curl -fs http://127.0.0.1:4500/api/health >/dev/null && break
    sleep 2
done
curl -fs http://127.0.0.1:4500/api/health >/dev/null && say "Done: https://$DOMAIN" || { echo "The app did not start: sudo journalctl -u bloodbank -n 50"; exit 1; }
