"use client";

import { useMemo, useState } from "react";

// Stateful React Simulator Types
interface SimEvent {
  id: string;
  title: string;
  organizer: string;
  attendees: string[];
  startUtc: string; // ISO string in UTC
  durationMinutes: number;
  recurrence: "NONE" | "DAILY" | "WEEKLY";
  interval: number;
  exceptions: string[]; // List of yyyy-mm-dd strings
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

const TIMEZONES: Record<string, { offset: number; label: string }> = {
  UTC: { offset: 0, label: "UTC (Greenwich Mean Time)" },
  EST: { offset: -5, label: "EST (Eastern Standard Time)" },
  IST: { offset: 5.5, label: "IST (Indian Standard Time)" },
  JST: { offset: 9, label: "JST (Japan Standard Time)" }
};

export default function Simulator() {
  const [events, setEvents] = useState<SimEvent[]>([
    {
      id: "ev-1",
      title: "Daily Sync Up",
      organizer: "alice@company.com",
      attendees: ["bob@company.com", "charlie@company.com"],
      startUtc: "2026-05-20T14:00:00.000Z", // 14:00 UTC
      durationMinutes: 45,
      recurrence: "DAILY",
      interval: 1,
      exceptions: []
    },
    {
      id: "ev-2",
      title: "Weekly Architecture Sync",
      organizer: "bob@company.com",
      attendees: ["alice@company.com"],
      startUtc: "2026-05-21T16:00:00.000Z", // 16:00 UTC on Thursday
      durationMinutes: 60,
      recurrence: "WEEKLY",
      interval: 1,
      exceptions: []
    }
  ]);

  const [currentTimezone, setCurrentTimezone] = useState("UTC");
  const [selectedUser, setSelectedUser] = useState("alice@company.com");
  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Timezone-aware Event Engine initialized.", type: "info" },
    { time: "13:50:02", message: "Loaded Alice & Bob's active shared calendar.", type: "info" }
  ]);

  // Form states
  const [newEventTitle, setNewEventTitle] = useState("");
  const [startDateStr, setStartDateStr] = useState("2026-05-20");
  const [startTimeStr, setStartTimeStr] = useState("10:00");
  const [duration, setDuration] = useState(60);
  const [recurrencePolicy, setRecurrencePolicy] = useState<"NONE" | "DAILY" | "WEEKLY">("NONE");
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [guestAlice, setGuestAlice] = useState(true);
  const [guestBob, setGuestBob] = useState(true);
  const [guestCharlie, setGuestCharlie] = useState(false);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Convert ZonedDateTime to and from offset strings helper
  const translateTime = (utcIsoStr: string, zone: string) => {
    const date = new Date(utcIsoStr);
    const offset = TIMEZONES[zone].offset;
    const localTime = new Date(date.getTime() + offset * 60 * 60 * 1000);
    return localTime.toISOString().replace("Z", "").replace("T", " ").substring(0, 16);
  };

  // Expand Events within query range (May 20, 2026 to May 26, 2026)
  const rangeStart = useMemo(() => new Date("2026-05-20T00:00:00.000Z"), []);
  const rangeEnd = useMemo(() => new Date("2026-05-26T23:59:59.000Z"), []);

  const expandedOccurrences = useMemo(() => {
    const occurrences: {
      id: string;
      title: string;
      organizer: string;
      attendees: string[];
      start: Date;
      end: Date;
      recurrence: string;
      eventRef: SimEvent;
    }[] = [];

    events.forEach(ev => {
      const start = new Date(ev.startUtc);
      const current = new Date(start.getTime());

      if (ev.recurrence === "NONE") {
        const end = new Date(current.getTime() + ev.durationMinutes * 60 * 1000);
        if (end >= rangeStart && current <= rangeEnd) {
          occurrences.push({
            id: `${ev.id}-single`,
            title: ev.title,
            organizer: ev.organizer,
            attendees: ev.attendees,
            start: new Date(current.getTime()),
            end,
            recurrence: "NONE",
            eventRef: ev
          });
        }
      } else {
        // Expand
        while (current < rangeEnd) {
          const dateStr = current.toISOString().split("T")[0];
          const isException = ev.exceptions.includes(dateStr);

          if (!isException) {
            const occurrenceEnd = new Date(current.getTime() + ev.durationMinutes * 60 * 1000);
            if (occurrenceEnd >= rangeStart) {
              occurrences.push({
                id: `${ev.id}-${dateStr}`,
                title: ev.title,
                organizer: ev.organizer,
                attendees: ev.attendees,
                start: new Date(current.getTime()),
                end: occurrenceEnd,
                recurrence: ev.recurrence,
                eventRef: ev
              });
            }
          }

          if (ev.recurrence === "DAILY") {
            current.setDate(current.getDate() + ev.interval);
          } else if (ev.recurrence === "WEEKLY") {
            current.setDate(current.getDate() + ev.interval * 7);
          }
        }
      }
    });

    // Sort occurrences chronologically
    return occurrences.sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [events, rangeStart, rangeEnd]);

  // Filter schedule for the selected user
  const userSchedule = useMemo(() => {
    return expandedOccurrences.filter(occ =>
      occ.organizer === selectedUser || occ.attendees.includes(selectedUser)
    );
  }, [expandedOccurrences, selectedUser]);

  // Check conflicts dynamically
  const conflicts = useMemo(() => {
    const list: string[] = []; // holds occurrence IDs that conflict
    for (let i = 0; i < userSchedule.length; i++) {
      for (let j = i + 1; j < userSchedule.length; j++) {
        const a = userSchedule[i];
        const b = userSchedule[j];
        if (a.start < b.end && a.end > b.start) {
          list.push(a.id);
          list.push(b.id);
        }
      }
    }
    return Array.from(new Set(list));
  }, [userSchedule]);

  const handleCreateEvent = () => {
    if (!newEventTitle.trim()) {
      addLog("Event title cannot be empty.", "warn");
      return;
    }

    // Build Start UTC Time
    // Parse inputs using neutral UTC or local to UTC conversion
    const localStartStr = `${startDateStr}T${startTimeStr}:00`;
    const offset = TIMEZONES[currentTimezone].offset;
    const localStartObj = new Date(localStartStr);
    const startUtcTime = new Date(localStartObj.getTime() - offset * 60 * 60 * 1000);

    const durationMs = duration * 60 * 1000;
    const checkStart = startUtcTime;
    const checkEnd = new Date(startUtcTime.getTime() + durationMs);

    // Build Attendee list
    const attendees: string[] = [];
    if (guestAlice) attendees.push("alice@company.com");
    if (guestBob) attendees.push("bob@company.com");
    if (guestCharlie) attendees.push("charlie@company.com");

    // Remove duplicates or organizer from attendees
    const filteredAttendees = attendees.filter(a => a !== selectedUser);

    // Conflict Check across all participants
    let foundConflict = false;
    const conflictUsers: string[] = [];

    // Check organizer
    expandedOccurrences.forEach(occ => {
      if (occ.organizer === selectedUser || occ.attendees.includes(selectedUser)) {
        if (occ.start < checkEnd && occ.end > checkStart) {
          foundConflict = true;
          conflictUsers.push(selectedUser);
        }
      }
    });

    // Check guests
    filteredAttendees.forEach(guest => {
      expandedOccurrences.forEach(occ => {
        if (occ.organizer === guest || occ.attendees.includes(guest)) {
          if (occ.start < checkEnd && occ.end > checkStart) {
            foundConflict = true;
            if (!conflictUsers.includes(guest)) {
              conflictUsers.push(guest);
            }
          }
        }
      });
    });

    if (foundConflict) {
      addLog(`⚠️ Scheduling Conflict Flagged! Overlap detected for: ${conflictUsers.join(", ")}.`, "warn");
    }

    const newEv: SimEvent = {
      id: `ev-${Math.floor(100 + Math.random() * 900)}`,
      title: newEventTitle,
      organizer: selectedUser,
      attendees: filteredAttendees,
      startUtc: startUtcTime.toISOString(),
      durationMinutes: duration,
      recurrence: recurrencePolicy,
      interval: recurrenceInterval,
      exceptions: []
    };

    setEvents(prev => [...prev, newEv]);
    addLog(`✓ Created event '${newEventTitle}' successfully.`, "success");
    setNewEventTitle("");
  };

  // Add exception date (cancel single occurrence)
  const handleCancelOccurrence = (eventId: string, dateStr: string) => {
    setEvents(prev => prev.map(ev => {
      if (ev.id === eventId) {
        addLog(`Excluding occurrence on date ${dateStr} from recurring series '${ev.title}'.`, "success");
        return { ...ev, exceptions: [...ev.exceptions, dateStr] };
      }
      return ev;
    }));
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Top Banner Control Panel */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#34d399" }}>❖</span> Conflict-Aware Shared Calendar
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Timezone-neutral UTC storage, on-the-fly occurrence expansion, and interactive conflict checkpoints.
          </p>
        </div>
        <div style={{ display: "flex", gap: "12px" }}>
          <div>
            <label style={{ fontSize: "0.75rem", color: "#64748b", display: "block", marginBottom: "4px" }}>Select Viewer:</label>
            <select
              value={selectedUser}
              onChange={(e) => setSelectedUser(e.target.value)}
              style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.8rem"
              }}
            >
              <option value="alice@company.com">Alice (Product)</option>
              <option value="bob@company.com">Bob (Engineering)</option>
              <option value="charlie@company.com">Charlie (QA)</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: "0.75rem", color: "#64748b", display: "block", marginBottom: "4px" }}>Active Display Timezone:</label>
            <select
              value={currentTimezone}
              onChange={(e) => {
                setCurrentTimezone(e.target.value);
                addLog(`Switched view timezone to ${e.target.value} (Offset: ${TIMEZONES[e.target.value].offset} hrs).`, "info");
              }}
              style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.8rem"
              }}
            >
              {Object.keys(TIMEZONES).map(tz => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Form & Calendar Grid Split */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>

        {/* Left Side: Create Event & Invite Settings */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "14px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#34d399", margin: "0 0 4px 0", fontWeight: 650 }}>📅 Book Shared Event Room</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Event Subject Title:</label>
              <input
                type="text"
                placeholder="e.g. Sprint Review meeting"
                value={newEventTitle}
                onChange={(e) => setNewEventTitle(e.target.value)}
                style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Start Date:</label>
                <input
                  type="date"
                  value={startDateStr}
                  onChange={(e) => setStartDateStr(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Start Time ({currentTimezone}):</label>
                <input
                  type="time"
                  value={startTimeStr}
                  onChange={(e) => setStartTimeStr(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Recurrence Policy:</label>
                <select
                  value={recurrencePolicy}
                  onChange={(e) => setRecurrencePolicy(e.target.value as any)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                >
                  <option value="NONE">One-time Event</option>
                  <option value="DAILY">Daily Recurrence</option>
                  <option value="WEEKLY">Weekly Recurrence</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Interval:</label>
                <input
                  type="number"
                  min={1}
                  value={recurrenceInterval}
                  onChange={(e) => setRecurrenceInterval(Math.max(1, parseInt(e.target.value) || 1))}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Duration (Minutes):</label>
              <input
                type="number"
                min={15}
                max={240}
                value={duration}
                onChange={(e) => setDuration(parseInt(e.target.value) || 60)}
                style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                }}
              />
            </div>

            {/* Invite Attendees Checklist */}
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Invite Guests:</label>
              <div style={{ display: "flex", gap: "12px", background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.04)" }}>
                <label style={{ fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" }}>
                  <input type="checkbox" checked={guestAlice} onChange={(e) => setGuestAlice(e.target.checked)} /> Alice
                </label>
                <label style={{ fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" }}>
                  <input type="checkbox" checked={guestBob} onChange={(e) => setGuestBob(e.target.checked)} /> Bob
                </label>
                <label style={{ fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px", cursor: "pointer" }}>
                  <input type="checkbox" checked={guestCharlie} onChange={(e) => setGuestCharlie(e.target.checked)} /> Charlie
                </label>
              </div>
            </div>

            <button
              onClick={handleCreateEvent}
              style={{
                background: "linear-gradient(135deg, #34d399, #059669)", border: "none", color: "#000", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", fontSize: "0.85rem", marginTop: "6px"
              }}
            >
              Verify Conflicts and Book Room
            </button>
          </div>

        </div>

        {/* Right Side: Timeline & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Calendar Occurrences Grid */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>
              📅 Schedule Occurrences (May 20 – May 26)
            </h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "300px", overflowY: "auto" }}>
              {userSchedule.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: "0.8rem", textAlign: "center", padding: "20px 0" }}>
                  No calendar events booked in this window.
                </div>
              ) : (
                userSchedule.map(occ => {
                  const isConflicting = conflicts.includes(occ.id);
                  const displayStart = translateTime(occ.start.toISOString(), currentTimezone);
                  const displayEnd = translateTime(occ.end.toISOString(), currentTimezone).split(" ")[1];
                  const datePart = displayStart.split(" ")[0];
                  const timePart = displayStart.split(" ")[1];

                  return (
                    <div
                      key={occ.id}
                      style={{
                        background: isConflicting ? "rgba(239, 68, 68, 0.08)" : "rgba(0,0,0,0.15)",
                        border: isConflicting ? "1px solid rgba(239, 68, 68, 0.3)" : "1px solid rgba(255,255,255,0.04)",
                        borderRadius: "8px",
                        padding: "10px 12px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center"
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontWeight: "bold", fontSize: "0.85rem", color: isConflicting ? "#f87171" : "#fff" }}>
                            {occ.title}
                          </span>
                          {occ.recurrence !== "NONE" && (
                            <span style={{
                              background: "rgba(99,102,241,0.15)", color: "#a5b4fc", fontSize: "0.6rem", padding: "2px 6px", borderRadius: "4px"
                            }}>
                              🔁 {occ.recurrence}
                            </span>
                          )}
                          {isConflicting && (
                            <span style={{
                              background: "rgba(239, 68, 68, 0.15)", color: "#f87171", fontSize: "0.6rem", padding: "2px 6px", borderRadius: "4px", fontWeight: "bold"
                            }}>
                              Conflict
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                          📅 {datePart} | ⌚ {timePart} - {displayEnd} ({currentTimezone})
                        </div>
                        <div style={{ fontSize: "0.7rem", color: "#64748b" }}>
                          Organizer: {occ.organizer.split("@")[0]} | Guests: {occ.attendees.map(a => a.split("@")[0]).join(", ") || "None"}
                        </div>
                      </div>

                      {occ.recurrence !== "NONE" && (
                        <button
                          onClick={() => {
                            const dateString = occ.start.toISOString().split("T")[0];
                            handleCancelOccurrence(occ.eventRef.id, dateString);
                          }}
                          style={{
                            background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", color: "#f87171", padding: "4px 8px", borderRadius: "6px", fontSize: "0.7rem", cursor: "pointer"
                          }}
                        >
                          Cancel Occur
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Timezone Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "140px",
            display: "flex",
            flexDirection: "column",
            gap: "8px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Timezone Conversion and Expansion Logs</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#34d399" }}></span>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
              fontFamily: "monospace",
              fontSize: "0.7rem"
            }}>
              {logs.map((log, i) => (
                <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "warn" ? "#f87171" : "#94a3b8" }}>
                  [{log.time}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
