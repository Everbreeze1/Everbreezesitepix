import { Clock, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The database is behind the code - a column this screen selects does not exist
 * yet because its migration has not been applied.
 *
 * A distinct state rather than `ErrorState`, because "you may be offline" sends
 * the reader to check their signal when that is not the problem. Customers see
 * this, so it says only that the feature is not ready: which file to run, and on
 * what, is for us (see RECORD_MIGRATION in lib/field-records.functions.ts).
 *
 * Paired with `isPendingMigrationError` in lib/supabase-errors.ts, which is what
 * tells the two apart (Postgres 42703 rather than a fetch failure).
 */
export function PendingMigrationState({
  /** What is not available yet, in the reader's terms. */
  feature,
  onRetry,
  className,
}: {
  feature: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col items-center p-8 text-center", className)}>
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-400">
        <Clock className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold tracking-tight text-foreground">Not available yet</h3>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {feature} isn't available right now. Nothing has been lost. Please try again later.
      </p>
      {onRetry && (
        <Button onClick={onRetry} variant="outline" size="sm" className="mt-5">
          <RefreshCw className="mr-2 h-4 w-4" />
          Try again
        </Button>
      )}
    </Card>
  );
}
