# Horizontal Scaling, Redis & Load Balancer Deployment

This folder ships ready-to-use deployment configs for scaling NexGen ISP Platform horizontally behind an Nginx load balancer with a shared Redis 7 cache.

## Quick Start (VPS / Docker Host)
1. Copy `.env.example` to `.env` and fill in your secrets (`APP_ADMIN_PASSCODE`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, etc.).
2. Start the 3 stateless app replicas, Redis, and Nginx load balancer:
   ```bash
   docker compose -f deploy/docker-compose.yml up -d --build
   ```
3. Verify health through the load balancer:
   ```bash
   curl -i http://localhost/api/health
   ```

## Hostinger Shared Hosting Notes
- Shared hosting runs a single Apache/LiteSpeed + PHP/MySQL environment (no custom Redis daemon or Nginx LB containers).
- The Hostinger package automatically enables **Brotli/gzip compression**, **static cache headers**, **Argon2id password hashing** (with automatic fallback to bcrypt if a PHP build omits Argon2id), **sliding-window rate limiting**, **N+1-free batch billing**, **paginated `/v2/*` endpoints**, and **GitHub update/rollback** inside Super Admin → **System Ops & Updates**.
- To enable external Redis caching on Node VPS deployments, set `REDIS_URL=redis://host:6379` (or `rediss://...` for TLS). Without `REDIS_URL`, the app automatically uses a fast bounded in-memory LRU cache.
