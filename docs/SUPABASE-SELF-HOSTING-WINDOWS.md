# Supabase Self-Hosted on Windows (REDRO Medix)

This guide prepares a **test-only** Supabase instance for REDRO Medix using Docker Desktop on Windows 11/Windows Server with the WSL2 backend. It uses the official Supabase Docker Compose distribution; this repository does not fork or copy Supabase's service definitions.

> Do not use real patient information. Do not expose this test instance to the public internet. Self-hosting makes the operator responsible for security, updates, backups, monitoring, and recovery.

## 1. Host requirements

Official baseline for the full stack:

- Minimum: 4 GB RAM, 2 CPU cores, 40 GB SSD.
- Recommended: 8 GB+ RAM, 4 CPU cores+, 80 GB+ SSD.
- Windows with WSL2 and Docker Desktop (WSL2 backend), plus Git inside the WSL distribution.

The full stack downloads multiple container images and can consume substantial bandwidth and disk space. Check available resources and connection stability before pulling images.

## 2. Install the host prerequisites

1. Enable/install WSL2 and an Ubuntu LTS distribution.
2. Install Docker Desktop for Windows and enable **Use the WSL 2 based engine**.
3. In Docker Desktop settings, enable integration for the Ubuntu distribution.
4. Open the Ubuntu terminal and verify:

```bash
git --version
docker --version
docker compose version
```

Do not continue until all three commands work.

## 3. Fetch the official, pinned Supabase configuration

Run these commands in Ubuntu/WSL. The sparse checkout fetches only the official `docker/` directory instead of the full Supabase repository.

```bash
git clone --filter=blob:none --no-checkout --depth=1 --branch self-hosted/v0.8.7 https://github.com/supabase/supabase
cd supabase
git sparse-checkout init --cone
git sparse-checkout set docker
git checkout --quiet
cd ..
mkdir -p supabase-project
cp -a supabase/docker/. supabase-project/
cd supabase-project
cp .env.example .env
printf 'ref=self-hosted/v0.8.7\\n' > .supabase-version
```

The version is pinned deliberately. Review Supabase's self-hosted release notes before changing it; do not mix arbitrary service image versions.

## 4. Generate secrets before starting anything

Run the official scripts from `supabase-project`:

```bash
sh utils/generate-keys.sh --update-env
sh utils/add-new-auth-keys.sh --update-env
```

Set a unique, strong `DASHBOARD_PASSWORD` in `.env`. Configure these URL values for local-only testing:

- `SUPABASE_PUBLIC_URL=http://localhost:8000`
- `API_EXTERNAL_URL=http://localhost:8000/auth/v1`
- `SITE_URL=http://localhost:5173`

Keep every generated secret in this machine's `.env` only. Never commit `.env`, paste secret keys into chat, place a secret/service-role key in React or Electron renderer code, or upload secrets to GitHub. The client application may use only the publishable key.

## 5. Pull and start the stack

Only after secrets and URLs have been configured:

```bash
docker compose pull
sh run.sh start
docker compose ps
```

Wait until the required containers report healthy. If a service is unhealthy, inspect its logs rather than repeatedly restarting the entire stack:

```bash
sh run.sh logs
```

For local testing, Studio is normally available at `http://localhost:8000` and the API base URL is `http://localhost:8000`. Keep Docker/Windows firewall access restricted to the local machine. Do not configure router port forwarding or a public tunnel for this test stack.

To stop the stack without deleting its data:

```bash
sh run.sh stop
```

**Do not run `reset.sh`** unless you intentionally want to destroy the self-hosted database and its stored data.

## 6. REDRO Medix integration sequence

The application migration is a separate change and must be implemented and tested incrementally:

1. Add a single Supabase client using the instance URL and publishable key from environment configuration.
2. Create versioned SQL migrations for clinic, staff, patient, appointment, invoice, document metadata, and audit data.
3. Define tenant/clinic ownership and role authorization in database constraints and RLS policies. Do not trust role values supplied through user-editable profile metadata.
4. Configure Storage buckets and restrictive object policies for documents.
5. Move sign-in and session handling to Supabase Auth.
6. Migrate each screen's reads/writes to Supabase and test with synthetic records.
7. Remove SQLite and browser localStorage persistence only after the corresponding Supabase path has passed tests. No silent offline/local fallback is permitted.
8. Verify Electron packaging, web deployment configuration, RLS isolation, file access, session expiry, and explicit disconnected/error states.

The self-hosted stack is one Supabase project, not a multi-project cloud organization. Managed backups, point-in-time recovery, branching, and some cloud platform features are not included; backups and recovery must be designed and tested separately.

## Official references

- [Supabase self-hosting with Docker](https://supabase.com/docs/guides/self-hosting/docker)
- [Supabase self-hosting overview and limitations](https://supabase.com/docs/guides/self-hosting)
- [Official Docker Compose configuration](https://github.com/supabase/supabase/tree/master/docker)
