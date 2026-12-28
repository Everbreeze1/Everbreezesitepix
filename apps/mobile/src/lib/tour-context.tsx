import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { usePathname } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { canEditCompanyProfile } from "@/api/account-setup-view";
import { getMyTeam } from "@/api/team";
import { AppTour } from "@/components/AppTour";
import { useAuth } from "@/lib/auth";
import { isTourCandidate, TOUR_SEEN_FIELD, tourSeenKey, tourSteps } from "@/lib/app-tour";
import { supabase } from "@/lib/supabase";

/**
 * When the first sign-in tour opens, and what has to wait for it.
 *
 * Mounted once around the signed-in stack. The tour opens over Home and nowhere
 * else: a new person who arrives through a notification or a project link is on
 * their way to something, and gets the tour when they first reach Home.
 */

type TourPhase =
  /** Reading whether it was seen already. */
  | "checking"
  /** Not seen: opens as soon as Home is showing. */
  | "due"
  | "open"
  /** Closed, and still fading out. */
  | "closing"
  | "settled";

type TourContextValue = {
  /**
   * True once the tour is out of the way, or was never due. The account setup
   * wizard waits for this: iOS drops a modal presented while another is up.
   */
  settled: boolean;
  /** Opens the tour again, from the Knowledge Base. */
  replay: () => void;
};

const TourContext = createContext<TourContextValue>({ settled: true, replay: () => {} });

export function useTour(): TourContextValue {
  return useContext(TourContext);
}

/** Longer than the modal's own fade, so the next one is never presented over it. */
const CLOSE_MS = 500;

export function TourProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const onHome = usePathname() === "/";
  const [phase, setPhase] = useState<TourPhase>("checking");

  // The key every other screen reads the team under, so this costs no extra request.
  const teamQuery = useQuery({ queryKey: ["my-team"], queryFn: getMyTeam, enabled: !!user });

  useEffect(() => {
    if (phase !== "checking" || !user) return;
    if (!isTourCandidate(user, Date.now())) {
      setPhase("settled");
      return;
    }
    let cancelled = false;
    AsyncStorage.getItem(tourSeenKey(user.id))
      // Storage that cannot be read cannot be written either, and a tour that
      // returns on every launch is worse than one that never came.
      .catch(() => "unreadable")
      .then((seen) => {
        if (!cancelled) setPhase(seen ? "settled" : "due");
      });
    return () => {
      cancelled = true;
    };
  }, [phase, user]);

  // The words depend on the role, so it waits for the team to answer or fail.
  const ready = phase === "due" && onHome && !teamQuery.isLoading;
  useEffect(() => {
    if (!ready || !user) return;
    setPhase("open");
    // Marked on opening, not on closing: a tour abandoned once must not return.
    void AsyncStorage.setItem(tourSeenKey(user.id), "1").catch(() => {});
    void supabase.auth
      .updateUser({ data: { [TOUR_SEEN_FIELD]: new Date().toISOString() } })
      .catch(() => {});
  }, [ready, user]);

  useEffect(() => {
    if (phase !== "closing") return;
    const timer = setTimeout(() => setPhase("settled"), CLOSE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const close = useCallback(() => setPhase("closing"), []);
  const replay = useCallback(() => setPhase("open"), []);

  const team = teamQuery.data;
  // Without an answer it is the crew version, which is true for everybody.
  const lead = team ? canEditCompanyProfile(Boolean(team.team), team.myRole) : false;
  const fullName = user?.user_metadata?.full_name;
  const firstName = typeof fullName === "string" ? fullName.trim().split(/\s+/)[0] || null : null;
  const steps = useMemo(() => tourSteps(lead ? "lead" : "crew", firstName), [lead, firstName]);

  const value = useMemo(() => ({ settled: phase === "settled", replay }), [phase, replay]);

  return (
    <TourContext.Provider value={value}>
      {children}
      <AppTour visible={phase === "open"} steps={steps} onClose={close} />
    </TourContext.Provider>
  );
}
