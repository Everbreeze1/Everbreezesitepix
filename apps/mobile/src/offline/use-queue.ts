import { useEffect, useState } from "react";
import { queueSnapshot, subscribeToQueue, type QueueState } from "./sync";

/** Live outbox counts. Re-renders whenever the drain changes something. */
export function useQueue(): QueueState {
  const [counts, setCounts] = useState<QueueState>(queueSnapshot);

  useEffect(() => subscribeToQueue(setCounts), []);

  return counts;
}
