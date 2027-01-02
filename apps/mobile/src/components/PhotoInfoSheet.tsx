import { Linking } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { photoTakenLabel } from "@everlumen/shared";
import { mapsLink } from "@/api/photo-viewer-view";
import { reportPhotoFacts } from "@/api/report-builder";
import { Calendar, MapPin } from "@/ui/icons";
import { ListGroup, ListRow, RowDivider, Sheet } from "@/ui";

/** When and where a report photo was taken. For the team, never the customer. */
export function PhotoInfoSheet({
  photoId,
  onClose,
}: {
  photoId: string | null;
  onClose: () => void;
}) {
  const facts = useQuery({
    queryKey: ["report-photo-facts", photoId],
    queryFn: () => reportPhotoFacts([photoId!]),
    enabled: Boolean(photoId),
  });
  const photo = photoId ? facts.data?.[photoId] : undefined;
  const missing = facts.isLoading
    ? "Loading"
    : facts.error
      ? "Could not load. Close this and try again."
      : "Not recorded";
  const map =
    photo?.latitude != null && photo.longitude != null
      ? mapsLink(photo.latitude, photo.longitude, null)
      : null;
  return (
    <Sheet visible={photoId !== null} onClose={onClose} title="Photo details">
      <ListGroup>
        <ListRow
          icon={Calendar}
          title="Taken"
          subtitle={photoTakenLabel(photo?.taken_at) ?? missing}
        />
        <RowDivider />
        <ListRow
          icon={MapPin}
          title="Where"
          subtitle={map ? "Show on the map" : missing}
          onPress={map ? () => void Linking.openURL(map) : undefined}
        />
      </ListGroup>
    </Sheet>
  );
}
