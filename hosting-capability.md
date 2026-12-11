---
project: VHM Orders
profile: nextjs-ts
checked_at:
---

# Hosting capability sheet — VHM Orders

> Fill this **before** the agent proposes architecture, dependencies or build
> steps. The deployment environment is a real engineering constraint.
> **Local development capability is not production hosting capability.**

## Required capability

- **Runtime:**            <!-- e.g. PHP 8.3 -->
- **Framework:**          <!-- e.g. Laravel 11 (confirm compatible version) -->
- **Database:**           <!-- e.g. MySQL 8.0 / MariaDB 10.6 -->
- **Web server:**         <!-- e.g. Apache 2.4 -->
- **Hosting type:**       <!-- shared cPanel / VPS / managed cloud / PaaS -->
- **Shell access:**       <!-- full SSH / restricted SSH / none (file manager only) -->
- **Background jobs:**    <!-- cron available? queue worker? long-running processes? -->
- **Frontend build:**     <!-- Node available on host? or build locally/CI and upload -->
- **Storage:**            <!-- disk quota, symlink support, object storage? -->
- **Email:**              <!-- local mail, SMTP provider, rate limits, SPF/DKIM -->

## What the host provides

Record the actual answers, with how you verified them.

| Capability | Actual | Verified by |
|---|---|---|
| Runtime | | |
| Database version | | |
| PHP extensions / native modules | | |
| Cron | | |
| Symlinks | | |
| Outbound HTTP | | |
| Inbound webhooks | | |
| SSL | | |

## Compatibility verdict

- **Every dependency has a reason:** yes / no
- **Anything the host cannot do:**

-

## Build and deploy location

- **Frontend assets built:** <!-- locally / CI / on host -->
- **Migrations run:** <!-- by whom, using what access -->
- **Secrets stored:** <!-- outside web root, never in repo -->

## Incompatibilities and alternatives

| Requirement | Host reality | Alternative |
|---|---|---|
| | | |

> Compatibility is part of the definition of done. A project is not ready if it
> builds locally but depends on a runtime the production host cannot provide.
