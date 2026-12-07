#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu server. Safe to run again.
#   sudo bash setup.sh "<deploy public key>" [site address]
set -euo pipefail

DEPLOY_KEY="${1:-}"
SITE_ADDRESS="${2:-relayx.jatin-sharma.tech}"
APP_DIR=/opt/relayx

[[ $EUID -eq 0 ]] || { echo "Run with sudo."; exit 1; }
[[ "$DEPLOY_KEY" == ssh-* ]] || { echo 'Usage: sudo bash setup.sh "<deploy public key>" [site address]'; exit 1; }

echo "==> Installing Docker and fail2ban"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq ca-certificates curl fail2ban openssl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update -q
apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin
systemctl enable --now docker fail2ban

if [[ ! -f /swapfile ]]; then
  echo "==> Adding 2 GB of swap"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
  echo "vm.swappiness=10" > /etc/sysctl.d/99-relayx.conf
  sysctl -q -p /etc/sysctl.d/99-relayx.conf
fi

echo "==> Creating the deploy user"
id deploy &>/dev/null || useradd --create-home --shell /bin/bash deploy
usermod -aG docker deploy # note: docker access is equivalent to root
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
printf '%s\n' "$DEPLOY_KEY" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo "==> Allowing SSH keys only"
cat > /etc/ssh/sshd_config.d/00-relayx.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
sshd -t
systemctl reload-or-restart ssh

install -d -o deploy -g deploy "$APP_DIR"
if [[ ! -f "$APP_DIR/.env" ]]; then
  echo "==> Creating $APP_DIR/.env with random secrets"
  install -m 600 -o deploy -g deploy /dev/null "$APP_DIR/.env"
  cat > "$APP_DIR/.env" <<ENV
SITE_ADDRESS=$SITE_ADDRESS
IMAGE_TAG=latest
JWT_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
DEMO_PASSWORD=$(openssl rand -hex 8)
ENV
fi

TOKEN=$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60" || true)
IP=$(curl -fsS -m 3 -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4 || echo "<elastic-ip>")

cat <<DONE

Done. Add these GitHub Actions secrets:
  SSH_HOST         $IP
  SSH_KNOWN_HOSTS  $IP $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)
  SSH_KEY          the deploy PRIVATE key, from your computer
DONE
