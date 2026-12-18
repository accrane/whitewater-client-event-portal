"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type {
  Room,
  Reservation,
  CalendarState,
  PortalEventOption,
  GhlUserOption,
} from "./types";
import { api } from "./api";
import { getWeekRange, getDayRange } from "./utils";

// Two kinds of data, loaded on different schedules:
// - Reference data (rooms, linkable portal events, GHL coordinators) loads
//   once when the calendar opens. Portal events and coordinators come from
//   GoHighLevel, so paging weeks or changing filters never refetches them.
//   After a save, rooms and portal events reload (a new room or event may
//   have appeared); the coordinator list stays as loaded.
// - Reservations reload for every week/day/filter change. Each load carries
//   a sequence number and an AbortController, so a slow response for an
//   older week can never overwrite the week now on screen.
export function useCalendarData() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [portalEvents, setPortalEvents] = useState<PortalEventOption[]>([]);
  const [ghlUsers, setGhlUsers] = useState<GhlUserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [calendarState, setCalendarState] = useState<CalendarState>({
    currentDate: new Date(),
    viewMode: "week",
    selectedRoomId: null,
    statusFilter: "all",
  });

  const sequence = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  const referenceLoaded = useRef(false);

  const loadReservations = useCallback(
    async (options: { reloadReference?: boolean } = {}) => {
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      const requestId = ++sequence.current;
      const isCurrent = () =>
        requestId === sequence.current && !controller.signal.aborted;

      try {
        setLoading(true);
        setError(null);

        const range =
          calendarState.viewMode === "week"
            ? getWeekRange(calendarState.currentDate)
            : getDayRange(calendarState.currentDate);

        const firstLoad = !referenceLoaded.current;
        const reloadReference = firstLoad || options.reloadReference === true;

        const [reservationsData, roomsData, portalEventsData, ghlUsersData] =
          await Promise.all([
            api.reservations.list(
              {
                start: range.start.toISOString(),
                end: range.end.toISOString(),
                ...(calendarState.selectedRoomId
                  ? { room_id: calendarState.selectedRoomId }
                  : {}),
                ...(calendarState.statusFilter !== "all"
                  ? { status: calendarState.statusFilter }
                  : {}),
              },
              controller.signal,
            ),
            reloadReference ? api.rooms.list(controller.signal) : null,
            reloadReference ? api.portalEvents.list(controller.signal) : null,
            firstLoad ? api.ghlUsers.list(controller.signal) : null,
          ]);

        if (!isCurrent()) return;
        setReservations(reservationsData);
        if (roomsData) setRooms(roomsData);
        if (portalEventsData) setPortalEvents(portalEventsData);
        if (ghlUsersData) setGhlUsers(ghlUsersData);
        referenceLoaded.current = true;
      } catch (err) {
        if (!isCurrent()) return;
        setError(err instanceof Error ? err.message : "Failed to load data");
      } finally {
        if (requestId === sequence.current) setLoading(false);
      }
    },
    [
      calendarState.currentDate,
      calendarState.viewMode,
      calendarState.selectedRoomId,
      calendarState.statusFilter,
    ],
  );

  useEffect(() => {
    // Deferred so state updates happen in the fetch callback rather than
    // synchronously in the effect body; also debounces rapid week/day paging.
    const id = setTimeout(() => void loadReservations(), 0);
    return () => clearTimeout(id);
  }, [loadReservations]);

  useEffect(() => () => inFlight.current?.abort(), []);

  // After a save: reservations plus rooms and portal events.
  const refetch = useCallback(
    () => loadReservations({ reloadReference: true }),
    [loadReservations],
  );

  return {
    rooms,
    reservations,
    portalEvents,
    ghlUsers,
    loading,
    error,
    calendarState,
    setCalendarState,
    refetch,
  };
}
