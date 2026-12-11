# Deploying RelayX

One EC2 `t4g.small` runs everything with Docker Compose. Caddy serves the web app, handles HTTPS, and proxies `/api` and `/ws`. Expect about $14/month before tax in Mumbai.

There are **no backups**: if the server's disk is lost, so are all accounts and messages.

## First-time setup

### 1. AWS (region: Mumbai, `ap-south-1`)
1. **Billing → Budgets:** create a $20 monthly budget with an email alert.
2. **EC2 → Launch instance:**
   - Image: Ubuntu Server LTS, **64-bit (Arm)**
   - Type: `t4g.small`
   - Key pair: create one and keep the `.pem` file safe
   - Security group: allow SSH (22), HTTP (80) and HTTPS (443) from anywhere. SSH is open because GitHub's runners have no fixed IP; the setup script allows keys only
   - Storage: 20 GB gp3, encrypted
   - Advanced details: termination protection **on**, credit specification **Standard**, metadata version **V2 only**
3. **EC2 → Elastic IPs:** allocate one and associate it with the instance.

### 2. DNS
In the DNS panel for `jatin-sharma.tech`, add one record. Leave `@` and `www` alone; they run the portfolio.

| Type | Name | Value |
|---|---|---|
| A | `relayx` | the Elastic IP |

`dig +short relayx.jatin-sharma.tech` should print the IP before you deploy, or the certificate can't be issued.

### 3. Server
Push this repo to GitHub first. Then, on your computer, create a key used only for deploys:

```sh
ssh-keygen -t ed25519 -N "" -C relayx-deploy -f ~/.ssh/relayx_deploy
cat ~/.ssh/relayx_deploy.pub
```

Connect and run the setup script with that public key:

```sh
chmod 400 your-key.pem
ssh -i your-key.pem ubuntu@<elastic-ip>

curl -fsSLO https://raw.githubusercontent.com/JatinSharma222/RelayX/main/deploy/setup.sh
sudo bash setup.sh "ssh-ed25519 AAAA... relayx-deploy"
```

It generates the secrets in `/opt/relayx/.env` and prints the values for the next step.

### 4. GitHub
**Settings → Secrets and variables → Actions**, add:

| Secret | Value |
|---|---|
| `SSH_HOST` | printed by the setup script |
| `SSH_KNOWN_HOSTS` | printed by the setup script (the whole line) |
| `SSH_KEY` | contents of `~/.ssh/relayx_deploy`, the private key |

Then **Actions → Deploy → Run workflow**.

### 5. Demo data
After the first deploy, on the server:

```sh
sudo -iu deploy
cd /opt/relayx
docker compose run --rm seed
grep DEMO_PASSWORD .env
```

The sign-in page fills in `maya_chen` / `demo-password`, so any visitor can look around as Maya. The other demo accounts use the private `DEMO_PASSWORD`. Don't share anything private with Maya: every visitor can read it.

Maya owns Northwind Studio, so visitors can delete things there. Reset the demo every night at 04:00 IST (the server clock is UTC):

```sh
(crontab -l 2>/dev/null | grep -v 'run --rm -T seed'; echo '30 22 * * * cd /opt/relayx && docker compose run --rm -T seed > seed.log 2>&1') | crontab -
```

Each reset **replaces** the demo accounts and every server they own, including anything posted there, and signs demo users out. Other accounts and servers are kept, apart from messages the demo accounts sent and DMs with them.

## Day to day
- **Deploy:** push, then run the Deploy workflow. It runs the tests first and stops if they fail. Expect a few seconds of downtime; clients reconnect.
- **Roll back:** run the workflow with the full commit SHA of an earlier deploy. This skips the tests and the build. Database migrations are not undone.

On the server, as `deploy` in `/opt/relayx`:

```sh
docker compose ps
docker compose logs -f --tail=100 server ws
docker stats --no-stream
docker compose exec postgres psql -U relayx
```

Never run `docker compose down -v`: it deletes the database.

Changing `POSTGRES_PASSWORD` in `.env` later doesn't change the existing database's password. Changing `JWT_SECRET` signs everyone out.

Stopping the instance stops compute charges, but the disk and Elastic IP still bill.
