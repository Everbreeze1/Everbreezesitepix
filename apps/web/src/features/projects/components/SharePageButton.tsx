import { useState } from "react";
import { Copy, Globe, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { setProjectPageShare } from "@/lib/project-pages.functions";

export interface PageShare {
  token: string | null;
  revoked: boolean;
}

/** Share a document by link, and turn the link off again. */
export function SharePageButton({
  pageId,
  title,
  share: { token: shareToken, revoked },
  onChange,
  primary = false,
}: {
  pageId: string;
  title: string;
  share: PageShare;
  onChange: (next: PageShare) => void;
  /** The main thing to do here, even before it is shared. */
  primary?: boolean;
}) {
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUpdating, setShareUpdating] = useState(false);

  async function handleToggleShare(enable: boolean) {
    setShareUpdating(true);
    try {
      const res = await setProjectPageShare({ data: { pageId, enable } });
      onChange({ token: res.shareToken, revoked: !enable });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update sharing");
    } finally {
      setShareUpdating(false);
    }
  }

  async function copyShareLink() {
    if (!shareToken) return;
    const url = `${window.location.origin}/share/pages/${shareToken}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied to clipboard");
    } catch {
      // The Clipboard API rejects outside a secure context, and in some
      // browsers when the document isn't focused. Unhandled, that was a silent
      // no-op plus a console rejection - the link sits right there, so say to
      // copy it by hand.
      toast.error("Couldn't copy automatically - select the link and copy it");
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant={revoked && !primary ? "outline" : "default"}
        onClick={() => setShareOpen(true)}
      >
        <Share2 className="mr-1.5 h-3.5 w-3.5" />
        {revoked ? "Share" : "Shared"}
      </Button>
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Share "{title}"</DialogTitle>
            <DialogDescription>
              Anyone with the link can view a read-only copy of this document.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2.5">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <div>
                <p className="text-sm font-bold text-foreground">
                  {revoked ? "Link sharing off" : "Anyone with the link"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {revoked
                    ? "Only you can see this document"
                    : "Viewers can read and download a PDF"}
                </p>
              </div>
            </div>
            {shareUpdating ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <Switch checked={!revoked} onCheckedChange={handleToggleShare} />
            )}
          </div>

          {!revoked && shareToken && (
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={`${window.location.origin}/share/pages/${shareToken}`}
                className="h-9 text-xs"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button size="sm" onClick={copyShareLink}>
                <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
