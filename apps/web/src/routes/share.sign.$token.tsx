import { createFileRoute } from "@tanstack/react-router";
import { SignDocumentPage } from "@/features/projects/pages/SignDocumentPage";

export const Route = createFileRoute("/share/sign/$token")({
  head: () => ({
    meta: [
      { title: "Sign document - Everlumen" },
      { name: "description", content: "A document sent to you to sign." },
      { name: "robots", content: "noindex,nofollow" },
      // The link is the key, so it must not travel to other sites.
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SignRoute,
});

function SignRoute() {
  const { token } = Route.useParams();
  return <SignDocumentPage token={token} />;
}
