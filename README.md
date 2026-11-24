# Gather — Event Planner

A role-aware event workspace built with Next.js and SQLite. Administrators manage spaces and events and can see RSVP totals and individual responses. Members can browse spaces, accept or decline events, download calendar invites, and receive in-app notifications.

## Get started

1. Install dependencies with `npm install`.
2. Start the app with `npm run dev`.
3. Open [http://localhost:3000](http://localhost:3000).

Events and account data are stored locally in `data/events.db`, which is created automatically and ignored by Git.

## Local accounts

- Administrator: `admin@gather.local` / `Admin123!`
- Member: `user@gather.local` / `User123!`

These accounts are seeded for local development. Change the authentication setup and credentials before using this application in production.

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
