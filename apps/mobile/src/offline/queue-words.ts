/**
 * What the queue banner says, from what is waiting and whether there is signal.
 *
 * Free of imports so the wording can be tested on its own.
 */
export type QueueWords = {
  pending: number;
  sending: number;
  photos: number;
  videos: number;
  summaries: number;
  online: boolean;
};

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function join(parts: string[]): string {
  if (parts.length < 2) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** "3 photos uploading", "2 photos and 1 video waiting for signal". */
export function queueTitle(queue: QueueWords): string {
  const { photos, videos, summaries, online } = queue;
  const media = [
    ...(photos ? [count(photos, "photo")] : []),
    ...(videos ? [count(videos, "video")] : []),
  ];
  // Photos and videos are what people look for, so edits beside them go unsaid.
  if (media.length) return `${join(media)} ${online ? "uploading" : "waiting for signal"}`;
  if (summaries) {
    const what = summaries === 1 ? "Walkthrough summary" : `${summaries} walkthrough summaries`;
    return `${what} ${online ? "being written" : "waiting for signal"}`;
  }
  const changes = count(queue.pending + queue.sending, "change");
  return `${changes} ${online ? "saving" : "waiting for signal"}`;
}

/** The line under it. */
export function queueDetail(queue: QueueWords): string {
  if (!queue.online) {
    return "Safe on this phone. Sends by itself on cell service or Wi-Fi.";
  }
  if (queue.photos || queue.videos || queue.summaries) {
    return "Works on cell service or Wi-Fi. Keep the app open to finish sooner.";
  }
  return "Tap to see each one.";
}
