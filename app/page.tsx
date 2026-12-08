"use client";

import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

type User = { id: number; name: string; email: string; role: "admin" | "user" };
type Space = {
  id: number;
  name: string;
  description: string | null;
  eventCount: number;
  joined: boolean;
};
type Attendee = {
  id: number;
  name: string;
  email: string;
  status: "accepted" | "declined" | "pending";
};
type EventItem = {
  id: number;
  title: string;
  description: string | null;
  location: string;
  startsAt: string;
  spaceId: number;
  spaceName: string;
  creatorName: string;
  acceptedCount: number;
  declinedCount: number;
  pendingCount: number;
  myStatus: "accepted" | "declined" | null;
  attendees?: Attendee[];
};
type NotificationItem = {
  id: number;
  title: string;
  message: string;
  eventId: number | null;
  read: boolean;
  createdAt: string;
};

const loginSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});
const eventSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Event name is required.")
    .max(120, "Use 120 characters or fewer."),
  startsAt: z
    .string()
    .min(1, "Date and time are required.")
    .refine((value) => {
      const time = new Date(value).getTime();
      return !Number.isNaN(time) && time > Date.now();
    }, "Choose a future date and time."),
  location: z
    .string()
    .trim()
    .min(1, "Location is required.")
    .max(160, "Use 160 characters or fewer."),
  description: z.string().trim().max(500, "Use 500 characters or fewer."),
  spaceId: z
    .number({ error: "Choose a space." })
    .int()
    .positive("Choose a space."),
});
const spaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Space name is required.")
    .max(60, "Use 60 characters or fewer."),
  description: z.string().trim().max(240, "Use 240 characters or fewer."),
});
type LoginValues = z.infer<typeof loginSchema>;
type EventValues = z.infer<typeof eventSchema>;
type SpaceValues = z.infer<typeof spaceSchema>;

const pad = (value: number) => String(value).padStart(2, "0");
function localDateTime(value: string | Date) {
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function minimumDateTime() {
  const date = new Date(Date.now() + 60_000);
  date.setSeconds(0, 0);
  return localDateTime(date);
}
const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

function Icon({
  name,
}: {
  name: "edit" | "delete" | "calendar" | "check" | "close" | "bell";
}) {
  const paths = {
    edit: "M4 20h4l11-11-4-4L4 16v4Zm9.5-13.5 4 4",
    delete: "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5",
    calendar: "M5 4v3m14-3v3M4 9h16M5 6h14a1 1 0 0 1 1 1v13H4V7a1 1 0 0 1 1-1Z",
    check: "m5 12 4 4L19 6",
    close: "M6 6l12 12M18 6 6 18",
    bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4",
  };
  return (
    <svg
      className="ui-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function FieldError({ message, id }: { message?: string; id: string }) {
  return message ? (
    <small className="field-error" id={id} role="alert">
      {message}
    </small>
  ) : null;
}

async function jsonRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(body.error ?? "Something went wrong.");
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [responseHistory, setResponseHistory] = useState<EventItem[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [activeSpace, setActiveSpace] = useState<number | "all">("all");
  const [editingEvent, setEditingEvent] = useState<number | null>(null);
  const [editingSpace, setEditingSpace] = useState<number | null>(null);
  const [minimumStartsAt, setMinimumStartsAt] = useState("");
  const [modal, setModal] = useState<{
    kind: "event" | "space";
    id: number;
    title: string;
  } | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    mode: "onChange",
    defaultValues: { email: "", password: "" },
  });
  const eventForm = useForm<EventValues>({
    resolver: zodResolver(eventSchema),
    mode: "onChange",
    defaultValues: {
      title: "",
      startsAt: "",
      location: "",
      description: "",
      spaceId: 0,
    },
  });
  const spaceForm = useForm<SpaceValues>({
    resolver: zodResolver(spaceSchema),
    mode: "onChange",
    defaultValues: { name: "", description: "" },
  });
  const resetEventFields = eventForm.reset;

  useEffect(() => {
    const update = () => setMinimumStartsAt(minimumDateTime());
    const timer = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 30_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth", { cache: "no-store" })
      .then((response) => response.json())
      .then(async ({ user: sessionUser }: { user: User | null }) => {
        if (!active) return;
        setUser(sessionUser);
        if (sessionUser) {
          const [eventData, spaceData, notificationData, historyData] =
            await Promise.all([
              jsonRequest<EventItem[]>("/api/events"),
              jsonRequest<Space[]>("/api/spaces"),
              sessionUser.role === "user"
                ? jsonRequest<NotificationItem[]>("/api/notifications")
                : Promise.resolve([]),
              sessionUser.role === "user"
                ? jsonRequest<EventItem[]>("/api/events?view=history")
                : Promise.resolve([]),
            ]);
          if (!active) return;
          setEvents(eventData);
          setSpaces(spaceData);
          setNotifications(notificationData);
          setResponseHistory(historyData);
          resetEventFields({
            title: "",
            startsAt: "",
            location: "",
            description: "",
            spaceId: spaceData[0]?.id ?? 0,
          });
        }
      })
      .catch(
        () =>
          active &&
          setNotice({ type: "error", text: "Could not load your workspace." }),
      )
      .finally(() => active && setBooting(false));
    return () => {
      active = false;
    };
  }, [resetEventFields]);

  useEffect(() => {
    if (!user) return;
    let active = true;

    const refreshDashboard = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const [eventData, spaceData, notificationData, historyData] =
          await Promise.all([
            jsonRequest<EventItem[]>("/api/events"),
            jsonRequest<Space[]>("/api/spaces"),
            user.role === "user"
              ? jsonRequest<NotificationItem[]>("/api/notifications")
              : Promise.resolve(null),
            user.role === "user"
              ? jsonRequest<EventItem[]>("/api/events?view=history")
              : Promise.resolve(null),
          ]);
        if (!active) return;
        setEvents(eventData);
        setSpaces(spaceData);
        if (notificationData) setNotifications(notificationData);
        if (historyData) setResponseHistory(historyData);
      } catch {
        // Keep the current dashboard visible during a transient background failure.
      }
    };

    const refreshOnFocus = () => {
      void refreshDashboard();
    };
    const interval = window.setInterval(() => void refreshDashboard(), 3_000);
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [user]);

  const visibleEvents = useMemo(
    () =>
      activeSpace === "all"
        ? events
        : events.filter((event) => event.spaceId === activeSpace),
    [events, activeSpace],
  );

  async function refreshEvents() {
    setEvents(await jsonRequest<EventItem[]>("/api/events"));
  }
  async function refreshSpaces() {
    setSpaces(await jsonRequest<Space[]>("/api/spaces"));
  }

  async function login(values: LoginValues) {
    setBusy("login");
    setNotice(null);
    try {
      const result = await jsonRequest<{ user: User }>("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      setUser(result.user);
      const [eventData, spaceData, notificationData, historyData] =
        await Promise.all([
          jsonRequest<EventItem[]>("/api/events"),
          jsonRequest<Space[]>("/api/spaces"),
          result.user.role === "user"
            ? jsonRequest<NotificationItem[]>("/api/notifications")
            : Promise.resolve([]),
          result.user.role === "user"
            ? jsonRequest<EventItem[]>("/api/events?view=history")
            : Promise.resolve([]),
        ]);
      setEvents(eventData);
      setSpaces(spaceData);
      setNotifications(notificationData);
      setResponseHistory(historyData);
      eventForm.reset({
        title: "",
        startsAt: "",
        location: "",
        description: "",
        spaceId: spaceData[0]?.id ?? 0,
      });
    } catch (error) {
      setNotice({
        type: "error",
        text: error instanceof Error ? error.message : "Could not sign in.",
      });
    } finally {
      setBusy("");
    }
  }

  async function logout() {
    await fetch("/api/auth", { method: "DELETE" });
    setUser(null);
    setEvents([]);
    setResponseHistory([]);
    setSpaces([]);
    setNotifications([]);
    setNotice(null);
    loginForm.reset();
  }

  function resetEventForm() {
    setEditingEvent(null);
    eventForm.reset({
      title: "",
      startsAt: "",
      location: "",
      description: "",
      spaceId: spaces[0]?.id ?? 0,
    });
  }

  function editEvent(event: EventItem) {
    setEditingEvent(event.id);
    eventForm.reset({
      title: event.title,
      startsAt: localDateTime(event.startsAt),
      location: event.location,
      description: event.description ?? "",
      spaceId: event.spaceId,
    });
    document
      .getElementById("event-editor")
      ?.scrollIntoView({ behavior: "smooth" });
  }

  async function saveEvent(values: EventValues) {
    setBusy("event");
    setNotice(null);
    try {
      await jsonRequest("/api/events", {
        method: editingEvent ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          ...(editingEvent ? { id: editingEvent } : {}),
          startsAt: new Date(values.startsAt).toISOString(),
        }),
      });
      await refreshEvents();
      resetEventForm();
      setNotice({
        type: "success",
        text: editingEvent
          ? "Event updated."
          : "Event created and members notified.",
      });
    } catch (error) {
      setNotice({
        type: "error",
        text: error instanceof Error ? error.message : "Could not save event.",
      });
    } finally {
      setBusy("");
    }
  }

  async function saveSpace(values: SpaceValues) {
    setBusy("space");
    setNotice(null);
    try {
      await jsonRequest("/api/spaces", {
        method: editingSpace ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          ...(editingSpace ? { id: editingSpace } : {}),
        }),
      });
      await Promise.all([refreshSpaces(), refreshEvents()]);
      setEditingSpace(null);
      spaceForm.reset();
      setNotice({
        type: "success",
        text: editingSpace ? "Space updated." : "Space created.",
      });
    } catch (error) {
      setNotice({
        type: "error",
        text: error instanceof Error ? error.message : "Could not save space.",
      });
    } finally {
      setBusy("");
    }
  }

  async function confirmDelete() {
    if (!modal) return;
    setBusy("delete");
    setNotice(null);
    try {
      await jsonRequest(
        modal.kind === "event" ? "/api/events" : "/api/spaces",
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: modal.id }),
        },
      );
      await Promise.all([refreshEvents(), refreshSpaces()]);
      setModal(null);
      setNotice({
        type: "success",
        text: `${modal.kind === "event" ? "Event" : "Space"} deleted.`,
      });
    } catch (error) {
      setNotice({
        type: "error",
        text: error instanceof Error ? error.message : "Could not delete.",
      });
    } finally {
      setBusy("");
    }
  }

  async function respond(eventId: number, status: "accepted" | "declined") {
    setBusy(`rsvp-${eventId}`);
    setNotice(null);
    try {
      await jsonRequest("/api/rsvps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, status }),
      });
      setEvents((current) => current.filter((event) => event.id !== eventId));
      setResponseHistory(
        await jsonRequest<EventItem[]>("/api/events?view=history"),
      );
      setNotice({
        type: "success",
        text:
          status === "accepted"
            ? "You’re joining this event."
            : "Response saved as declined.",
      });
    } catch (error) {
      setNotice({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not save your response.",
      });
    } finally {
      setBusy("");
    }
  }

  async function markNotifications(id?: number) {
    const updated = await jsonRequest<NotificationItem[]>(
      "/api/notifications",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : {}),
      },
    );
    setNotifications(updated);
  }

  async function changeMembership(spaceId: number, join: boolean) {
    setBusy(`space-membership-${spaceId}`);
    setNotice(null);
    try {
      await jsonRequest("/api/memberships", {
        method: join ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spaceId }),
      });
      const [spaceData, eventData, notificationData] = await Promise.all([
        jsonRequest<Space[]>("/api/spaces"),
        jsonRequest<EventItem[]>("/api/events"),
        jsonRequest<NotificationItem[]>("/api/notifications"),
      ]);
      setSpaces(spaceData);
      setEvents(eventData);
      setNotifications(notificationData);
      if (!join && activeSpace === spaceId) setActiveSpace("all");
      setNotice({
        type: "success",
        text: join ? "You joined the space." : "You left the space.",
      });
    } catch (error) {
      setNotice({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not update space membership.",
      });
    } finally {
      setBusy("");
    }
  }

  async function openNotification(notification: NotificationItem) {
    if (!notification.read) await markNotifications(notification.id);
    const event = events.find((item) => item.id === notification.eventId);
    if (event) setActiveSpace(event.spaceId);
    setNotificationsOpen(false);
    window.setTimeout(
      () =>
        document
          .getElementById(`event-${notification.eventId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      0,
    );
  }

  if (booting)
    return (
      <main className="auth-shell">
        <div className="loader" />
        <p>Opening Gather…</p>
      </main>
    );

  if (!user)
    return (
      <main className="auth-shell">
        <section className="login-card">
          <div className="login-brand">
            <span className="brand-mark">g</span>
            <div>
              <strong>gather</strong>
              <small>Event workspace</small>
            </div>
          </div>
          <div className="eyebrow">WELCOME BACK</div>
          <h1>Sign in to your space.</h1>
          <p className="login-copy">
            {process.env.NODE_ENV === "development"
              ? "Use one of the seeded local accounts to preview each role."
              : "Sign in with your Gather account."}
          </p>
          {notice && (
            <div className={`app-notice ${notice.type}`}>{notice.text}</div>
          )}
          <form
            onSubmit={loginForm.handleSubmit(login)}
            noValidate
            className="login-form"
          >
            <label className="app-field">
              <span>Email</span>
              <input
                {...loginForm.register("email")}
                type="email"
                aria-invalid={Boolean(loginForm.formState.errors.email)}
              />
              <FieldError
                id="login-email-error"
                message={loginForm.formState.errors.email?.message}
              />
            </label>
            <label className="app-field">
              <span>Password</span>
              <input
                {...loginForm.register("password")}
                type="password"
                aria-invalid={Boolean(loginForm.formState.errors.password)}
              />
              <FieldError
                id="login-password-error"
                message={loginForm.formState.errors.password?.message}
              />
            </label>
            <button className="primary-button wide" disabled={busy === "login"}>
              {busy === "login" ? "Signing in…" : "Sign in"}
            </button>
          </form>
          {process.env.NODE_ENV === "development" && (
            <div className="demo-accounts">
              <button
                type="button"
                onClick={() =>
                  loginForm.reset({
                    email: "admin@gather.local",
                    password: "Admin123!",
                  })
                }
              >
                <strong>Admin</strong>
                <span>admin@gather.local · Admin123!</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  loginForm.reset({
                    email: "user@gather.local",
                    password: "User123!",
                  })
                }
              >
                <strong>User</strong>
                <span>user@gather.local · User123!</span>
              </button>
            </div>
          )}
        </section>
      </main>
    );

  return (
    <main className="dashboard-shell">
      <aside className="workspace-sidebar">
        <div className="login-brand">
          <span className="brand-mark">g</span>
          <strong>gather</strong>
        </div>
        <div className="role-pill">
          {user.role === "admin" ? "Administrator" : "Member"}
        </div>
        <nav>
          <button
            className={activeSpace === "all" ? "active" : ""}
            onClick={() => setActiveSpace("all")}
          >
            <span>All events</span>
            <b>{events.length}</b>
          </button>
          {spaces
            .filter((space) => user.role === "admin" || space.joined)
            .map((space) => (
              <button
                key={space.id}
                className={activeSpace === space.id ? "active" : ""}
                onClick={() => setActiveSpace(space.id)}
              >
                <span>{space.name}</span>
                <b>{space.eventCount}</b>
              </button>
            ))}
        </nav>
        <div className="profile-block">
          <span className="avatar">{user.name.charAt(0)}</span>
          <div>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
          </div>
          <button onClick={() => void logout()}>Sign out</button>
        </div>
      </aside>
      <section className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <div className="eyebrow">
              {user.role === "admin"
                ? "ADMIN CONTROL CENTER"
                : "YOUR EVENT HUB"}
            </div>
            <h1>
              {user.role === "admin"
                ? "Manage gatherings."
                : "Find your next plan."}
            </h1>
            <p>
              {user.role === "admin"
                ? "Create spaces, publish events, and track every response."
                : "Accept an invitation or add it to your calendar."}
            </p>
          </div>
          <div className="header-actions">
            {user.role === "admin" ? (
              <a className="primary-button" href="#event-editor">
                New event
              </a>
            ) : (
              <div className="notification-menu">
                <button
                  className="notification-button"
                  type="button"
                  aria-label="Notifications"
                  aria-expanded={notificationsOpen}
                  onClick={() => setNotificationsOpen((open) => !open)}
                >
                  <Icon name="bell" />
                  {notifications.some((item) => !item.read) && (
                    <span>
                      {notifications.filter((item) => !item.read).length}
                    </span>
                  )}
                </button>
                {notificationsOpen && (
                  <div className="notification-popover">
                    <div className="notification-heading">
                      <strong>Notifications</strong>
                      {notifications.some((item) => !item.read) && (
                        <button onClick={() => void markNotifications()}>
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="notification-list">
                      {notifications.length ? (
                        notifications.map((notification) => (
                          <button
                            key={notification.id}
                            className={notification.read ? "" : "unread"}
                            onClick={() => void openNotification(notification)}
                          >
                            <span className="notification-dot" />
                            <span>
                              <strong>{notification.title}</strong>
                              <small>{notification.message}</small>
                            </span>
                          </button>
                        ))
                      ) : (
                        <p>You’re all caught up.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>
        {notice && (
          <div className={`app-notice ${notice.type}`}>{notice.text}</div>
        )}

        <section className="events-section">
          <div className="section-heading">
            <div>
              <h2>
                {activeSpace === "all"
                  ? "Upcoming events"
                  : spaces.find((space) => space.id === activeSpace)?.name}
              </h2>
              <p>{visibleEvents.length} scheduled</p>
            </div>
          </div>
          <div className="event-card-grid">
            {visibleEvents.length ? (
              visibleEvents.map((event) => (
                <article
                  className="dashboard-event-card"
                  id={`event-${event.id}`}
                  key={event.id}
                >
                  <div className="event-card-top">
                    <span className="space-chip">{event.spaceName}</span>
                    {user.role === "admin" && (
                      <div className="card-actions">
                        <button
                          onClick={() => editEvent(event)}
                          aria-label={`Edit ${event.title}`}
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          className="danger"
                          onClick={() =>
                            setModal({
                              kind: "event",
                              id: event.id,
                              title: event.title,
                            })
                          }
                          aria-label={`Delete ${event.title}`}
                        >
                          <Icon name="delete" />
                        </button>
                      </div>
                    )}
                  </div>
                  <h3>{event.title}</h3>
                  <p className="event-time">
                    {formatDate(event.startsAt)} · {event.location}
                  </p>
                  {event.description && (
                    <p className="event-copy">{event.description}</p>
                  )}
                  {user.role === "admin" ? (
                    <div className="rsvp-admin">
                      <div className="count-row">
                        <span className="accepted">
                          <b>{event.acceptedCount}</b> accepted
                        </span>
                        <span className="declined">
                          <b>{event.declinedCount}</b> declined
                        </span>
                        <span>
                          <b>{event.pendingCount}</b> pending
                        </span>
                      </div>
                      <details>
                        <summary>View responses</summary>
                        <div className="attendee-list">
                          {event.attendees?.map((attendee) => (
                            <div key={attendee.id}>
                              <span>
                                <strong>{attendee.name}</strong>
                                <small>{attendee.email}</small>
                              </span>
                              <em className={attendee.status}>
                                {attendee.status}
                              </em>
                            </div>
                          ))}
                        </div>
                      </details>
                    </div>
                  ) : (
                    <div className="member-actions">
                      <div className="rsvp-buttons">
                        <button
                          className={
                            event.myStatus === "accepted"
                              ? "selected accept"
                              : "accept"
                          }
                          disabled={busy === `rsvp-${event.id}`}
                          onClick={() => void respond(event.id, "accepted")}
                        >
                          <Icon name="check" /> Accept
                        </button>
                        <button
                          className={
                            event.myStatus === "declined"
                              ? "selected decline"
                              : "decline"
                          }
                          disabled={busy === `rsvp-${event.id}`}
                          onClick={() => void respond(event.id, "declined")}
                        >
                          <Icon name="close" /> Decline
                        </button>
                      </div>
                      <a
                        className="calendar-link"
                        href={`/api/events/${event.id}/calendar`}
                      >
                        <Icon name="calendar" /> Add to calendar
                      </a>
                    </div>
                  )}
                </article>
              ))
            ) : (
              <div className="empty-dashboard">
                <h3>No events here yet</h3>
                <p>
                  {user.role === "admin"
                    ? "Create the first event in this space."
                    : "Check another space or come back later."}
                </p>
              </div>
            )}
          </div>
        </section>

        {user.role === "user" && (
          <>
            <section className="member-section">
              <div className="section-heading">
                <div>
                  <h2>Your responses</h2>
                  <p>Events you accepted or declined</p>
                </div>
              </div>
              <div className="response-list">
                {responseHistory.length ? (
                  responseHistory.map((event) => (
                    <article key={event.id}>
                      <span className={`response-status ${event.myStatus}`}>
                        {event.myStatus}
                      </span>
                      <div>
                        <h3>{event.title}</h3>
                        <p>
                          {formatDate(event.startsAt)} · {event.location}
                        </p>
                        <small>{event.spaceName}</small>
                      </div>
                      <a
                        className="calendar-link"
                        href={`/api/events/${event.id}/calendar`}
                      >
                        <Icon name="calendar" /> Calendar
                      </a>
                    </article>
                  ))
                ) : (
                  <div className="empty-dashboard">
                    <h3>No responses yet</h3>
                    <p>Accepted and declined events will appear here.</p>
                  </div>
                )}
              </div>
            </section>
            <section className="member-section">
              <div className="section-heading">
                <div>
                  <h2>Discover spaces</h2>
                  <p>
                    Join a space to see and receive notifications for its events
                  </p>
                </div>
              </div>
              <div className="discover-grid">
                {spaces.map((space) => (
                  <article key={space.id}>
                    <div>
                      <h3>{space.name}</h3>
                      <p>{space.description || "No description yet."}</p>
                      <small>{space.eventCount} upcoming events</small>
                    </div>
                    <button
                      className={
                        space.joined ? "secondary-button" : "primary-button"
                      }
                      disabled={busy === `space-membership-${space.id}`}
                      onClick={() =>
                        void changeMembership(space.id, !space.joined)
                      }
                    >
                      {busy === `space-membership-${space.id}`
                        ? "Saving…"
                        : space.joined
                          ? "Leave space"
                          : "Join space"}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}

        {user.role === "admin" ? (
          <>
            <section className="admin-panel" id="event-editor">
              <div className="panel-title">
                <div>
                  <div className="eyebrow">EVENT EDITOR</div>
                  <h2>{editingEvent ? "Edit event" : "Create an event"}</h2>
                </div>
                {editingEvent && (
                  <button className="text-button" onClick={resetEventForm}>
                    Cancel editing
                  </button>
                )}
              </div>
              <form
                className="admin-form"
                onSubmit={eventForm.handleSubmit(saveEvent)}
                noValidate
              >
                <label className="app-field full">
                  <span>Event name</span>
                  <input
                    {...eventForm.register("title")}
                    aria-invalid={Boolean(eventForm.formState.errors.title)}
                  />
                  <FieldError
                    id="event-title-error"
                    message={eventForm.formState.errors.title?.message}
                  />
                </label>
                <label className="app-field">
                  <span>Space</span>
                  <select
                    {...eventForm.register("spaceId", { valueAsNumber: true })}
                    aria-invalid={Boolean(eventForm.formState.errors.spaceId)}
                  >
                    <option value={0}>Choose a space</option>
                    {spaces.map((space) => (
                      <option value={space.id} key={space.id}>
                        {space.name}
                      </option>
                    ))}
                  </select>
                  <FieldError
                    id="event-space-error"
                    message={eventForm.formState.errors.spaceId?.message}
                  />
                </label>
                <label className="app-field">
                  <span>Date & time</span>
                  <input
                    {...eventForm.register("startsAt")}
                    type="datetime-local"
                    min={minimumStartsAt || undefined}
                    aria-invalid={Boolean(eventForm.formState.errors.startsAt)}
                  />
                  <FieldError
                    id="event-date-error"
                    message={eventForm.formState.errors.startsAt?.message}
                  />
                </label>
                <label className="app-field full">
                  <span>Location</span>
                  <input
                    {...eventForm.register("location")}
                    aria-invalid={Boolean(eventForm.formState.errors.location)}
                  />
                  <FieldError
                    id="event-location-error"
                    message={eventForm.formState.errors.location?.message}
                  />
                </label>
                <label className="app-field full">
                  <span>
                    Details <em>Optional</em>
                  </span>
                  <textarea
                    {...eventForm.register("description")}
                    rows={3}
                    aria-invalid={Boolean(
                      eventForm.formState.errors.description,
                    )}
                  />
                  <FieldError
                    id="event-description-error"
                    message={eventForm.formState.errors.description?.message}
                  />
                </label>
                <div className="form-submit">
                  <button
                    className="primary-button"
                    disabled={busy === "event"}
                  >
                    {busy === "event"
                      ? "Saving…"
                      : editingEvent
                        ? "Save changes"
                        : "Create event"}
                  </button>
                </div>
              </form>
            </section>
            <section className="admin-panel">
              <div className="panel-title">
                <div>
                  <div className="eyebrow">SPACES</div>
                  <h2>Organize your community</h2>
                </div>
              </div>
              <div className="space-manager">
                <div className="space-list">
                  {spaces.map((space) => (
                    <div className="space-row" key={space.id}>
                      <span>
                        <strong>{space.name}</strong>
                        <small>
                          {space.description || "No description"} ·{" "}
                          {space.eventCount} events
                        </small>
                      </span>
                      <div>
                        <button
                          onClick={() => {
                            setEditingSpace(space.id);
                            spaceForm.reset({
                              name: space.name,
                              description: space.description ?? "",
                            });
                          }}
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          className="danger"
                          onClick={() =>
                            setModal({
                              kind: "space",
                              id: space.id,
                              title: space.name,
                            })
                          }
                        >
                          <Icon name="delete" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <form
                  className="space-form"
                  onSubmit={spaceForm.handleSubmit(saveSpace)}
                  noValidate
                >
                  <h3>{editingSpace ? "Edit space" : "Add a space"}</h3>
                  <label className="app-field">
                    <span>Name</span>
                    <input
                      {...spaceForm.register("name")}
                      aria-invalid={Boolean(spaceForm.formState.errors.name)}
                    />
                    <FieldError
                      id="space-name-error"
                      message={spaceForm.formState.errors.name?.message}
                    />
                  </label>
                  <label className="app-field">
                    <span>Description</span>
                    <textarea
                      {...spaceForm.register("description")}
                      rows={3}
                      aria-invalid={Boolean(
                        spaceForm.formState.errors.description,
                      )}
                    />
                    <FieldError
                      id="space-description-error"
                      message={spaceForm.formState.errors.description?.message}
                    />
                  </label>
                  <div className="inline-actions">
                    {editingSpace && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setEditingSpace(null);
                          spaceForm.reset();
                        }}
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      className="primary-button"
                      disabled={busy === "space"}
                    >
                      {busy === "space"
                        ? "Saving…"
                        : editingSpace
                          ? "Save"
                          : "Add space"}
                    </button>
                  </div>
                </form>
              </div>
            </section>
          </>
        ) : null}
      </section>
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && busy !== "delete")
              setModal(null);
          }}
        >
          <section
            className="confirm-modal"
            role="alertdialog"
            aria-modal="true"
          >
            <div className="confirm-icon">
              <Icon name="delete" />
            </div>
            <h2>Delete this {modal.kind}?</h2>
            <p>
              <strong>{modal.title}</strong> will be permanently deleted. This
              cannot be undone.
            </p>
            <div className="confirm-actions">
              <button
                className="secondary-button"
                onClick={() => setModal(null)}
                disabled={busy === "delete"}
              >
                Cancel
              </button>
              <button
                className="danger-button"
                onClick={() => void confirmDelete()}
                disabled={busy === "delete"}
              >
                <Icon name="delete" />
                {busy === "delete" ? "Deleting…" : "Delete"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
