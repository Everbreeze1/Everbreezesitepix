import { Clock, MapPin, MoreVertical } from "lucide-react";
import { photoTakenLabel } from "@everlumen/shared";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PhotoInfo {
  takenAt: string | null;
  latitude: number | null;
  longitude: number | null;
}

/**
 * The three dots on a report photo: when and where it was taken.
 *
 * For the team only. The customer's page never draws it, and is never sent
 * what it shows.
 */
export function PhotoInfoButton({ info, className }: { info: PhotoInfo; className?: string }) {
  const taken = photoTakenLabel(info.takenAt);
  const hasSpot = info.latitude != null && info.longitude != null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Photo details"
          // The builder's tile is a drag surface; a click here is not a drag.
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80 print:hidden",
            className,
          )}
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-64 space-y-3 p-4 text-sm"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div>
            <div className="text-xs text-muted-foreground">Taken</div>
            <div className="font-medium">{taken ?? "Not recorded"}</div>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div>
            <div className="text-xs text-muted-foreground">Where</div>
            {hasSpot ? (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${info.latitude},${info.longitude}`}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                Show on the map
              </a>
            ) : (
              <div className="font-medium">Not recorded</div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
