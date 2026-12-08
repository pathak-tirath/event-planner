# Gather — Event Planner

A role-aware event workspace built with Next.js and SQLite. Administrators manage spaces and events and can see RSVP totals and individual responses. Members can browse spaces, accept or decline events, download calendar invites, and receive in-app notifications.

## Get started

1. Install dependencies with `npm install`.
2. Start the app with `npm run dev`.
3. Open [http://localhost:3000](http://localhost:3000).

Events and account data are stored locally in `data/events.db`, which is created automatically and ignored by Git.

## Run with Docker Compose

Create a `.env` file beside `compose.yaml` and set `GATHER_ADMIN_PASSWORD`
and `GATHER_MEMBER_PASSWORD` to two distinct passwords of at least 16 characters.

```sh
docker compose up --build -d
```

Open [http://localhost:3000](http://localhost:3000) and sign in as
`admin@gather.local` or `user@gather.local` with the corresponding password.
If port 3000 is occupied, set `GATHER_PORT` in `.env` and open that port instead.
The app initializes the libSQL database on first sign-in. Compose starts with a
fresh database in the `db-data` volume. `docker compose down` stops both
services and keeps the volume for the next run.

## Continuous integration

The Build and test workflow runs on pushes and pull requests. It checks lint,
builds the Docker image, and tests admin sign-in and space creation against a
fresh libSQL database. The workflow uses its own test credentials.

## Local accounts

- Administrator: `admin@gather.local` / `Admin123!`
- Member: `user@gather.local` / `User123!`

These credentials are for local development. Production uses private initial passwords supplied through environment variables.

## Free cloud deployment

For personal, non-commercial use, deploy to Vercel Hobby and connect a Turso Cloud database on its Free plan. In the Vercel project, use Node.js 24 and set these server-side environment variables for Production before deploying:

| Variable | Value |
| --- | --- |
| `TURSO_DATABASE_URL` | The Turso database URL |
| `TURSO_AUTH_TOKEN` | A database token with write access |
| `GATHER_ADMIN_PASSWORD` | A unique password of at least 16 characters for `admin@gather.local` |
| `GATHER_MEMBER_PASSWORD` | A different password of at least 16 characters for `user@gather.local` |

The app initializes a new hosted database on first sign-in. Existing events in `data/events.db` stay local unless you explicitly import them. The initial passwords are used when an account is created or still uses a local demo password.

## Roles

- Administrators can create, edit, and delete events; create and manage spaces; and inspect RSVP counts and member responses.
- Members explicitly join or leave spaces. They only see pending events and receive notifications for joined spaces.
- Accepted and declined events move into a response-history section with their date, time, location, status, and calendar download.

When an administrator creates an event, Gather creates a persistent notification for every member.

## API

- `GET /api/events` — list authenticated events and role-specific RSVP details.
- `POST`, `PATCH`, `DELETE /api/events` — administrator-only event management.
- `GET`, `POST`, `PATCH`, `DELETE /api/spaces` — authenticated listing and administrator-only management.
- `POST /api/rsvps` — member-only accept or decline response.
- `POST`, `DELETE /api/memberships` — member space subscriptions.
- `GET /api/events/:id/calendar` — authenticated iCalendar download.
- `GET`, `PATCH /api/notifications` — member notification inbox and read state.
