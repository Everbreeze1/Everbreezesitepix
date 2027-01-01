import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { deletePosition, savePosition } from "@/features/teams/api";
import { useConfirm } from "@/hooks/use-confirm";
import {
  POSITION_NAME_MAX,
  POSITION_SWITCHES,
  can,
  describePosition,
  type Capability,
  type PositionPermission,
  type TeamRole,
} from "@everlumen/shared/team-permissions";

type Position = { id: string; name: string; permissions: string[] };
type Draft = { id?: string; name: string; permissions: PositionPermission[] };

const COLUMNS: Array<{ role: TeamRole; label: string }> = [
  { role: "admin", label: "Owner and admins" },
  { role: "manager", label: "Manager" },
  { role: "standard", label: "Technician" },
  { role: "restricted", label: "Technician, assigned jobs only" },
];

const yes = () => "Yes";
const ask = (capability: Capability) => (role: TeamRole) => (can(role, capability) ? "Yes" : "No");

/** What each built-in position can do, read from the rules the server enforces. */
const ROWS: Array<[string, (role: TeamRole) => string]> = [
  ["See jobs", (r) => (can(r, "view_all_projects") ? "All" : "Assigned only")],
  ["Take photos, voice notes, videos and walkthroughs", yes],
  ["Write reports and documents", yes],
  ["Create tasks and take a free one", yes],
  ["Create jobs", ask("create_projects")],
  ["Share links with customers", ask("share_links")],
  ["Assign tasks to other people", ask("assign_tasks")],
  ["Put people on jobs", ask("assign_crew")],
  ["Send contracts for signature", ask("send_contracts")],
  [
    "Move photos and jobs to Trash",
    (r) => (can(r, "trash_anything") ? "Anyone's" : "Only their own"),
  ],
  ["Edit templates and labels", ask("manage_templates")],
  ["Run the Portfolio", ask("manage_portfolio")],
  [
    "Invite people and set positions",
    (r) =>
      can(r, "manage_users") ? "Anyone" : can(r, "manage_own_crew") ? "Technicians only" : "No",
  ],
  ["Delete for good", ask("destructive_actions")],
  ["Company details, plan and billing", ask("billing")],
];

const startFrom = (role: "standard" | "manager"): PositionPermission[] =>
  POSITION_SWITCHES.map((s) => s.id).filter((id) => can(role, id));

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** The Positions tab: what each position can do, and the ones the company made. */
export function PositionsPanel({ team, onChanged }: { team: any; onChanged: () => void }) {
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const positions: Position[] = team?.positions ?? [];
  const canEdit = team?.canEditPositions === true;
  // Only the owner is told that the plan is why. Nobody else sees the plan.
  const locked = !canEdit && team?.canEditPositions === false && team?.myRole === "owner";
  const holders = (id: string) =>
    ((team?.members ?? []) as any[]).filter((m) => m.position?.id === id).length;

  const remove = async (p: Position) => {
    const ok = await confirm({
      title: `Delete ${p.name}?`,
      description: "Nobody has this position. You can make it again later.",
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!ok) return;
    setBusyId(p.id);
    try {
      await deletePosition({ data: { id: p.id } });
      toast.success(`${p.name} deleted`);
      onChanged();
    } catch (e) {
      toast.error(message(e, "Could not delete the position"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-7">
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-border bg-muted text-[11.5px] font-semibold text-muted-foreground">
              <th className="px-[18px] py-3 font-semibold">Can they</th>
              {COLUMNS.map((c) => (
                <th key={c.role} className="w-[16%] px-3 py-3 align-bottom font-semibold">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([label, answer]) => (
              <tr key={label} className="border-b border-border last:border-b-0">
                <td className="px-[18px] py-3 text-foreground">{label}</td>
                {COLUMNS.map((c) => {
                  const text = answer(c.role);
                  return (
                    <td
                      key={c.role}
                      className={`px-3 py-3 ${text === "No" ? "text-faint" : "text-foreground"}`}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(canEdit || locked) && (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-foreground">Your own positions</h2>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                Name a position, choose what it can do, then give it to people on the Crew tab.
              </p>
            </div>
            {canEdit && (
              <Button
                size="sm"
                onClick={() => setDraft({ name: "", permissions: startFrom("standard") })}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                New position
              </Button>
            )}
          </div>

          {locked ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-[18px] py-4 text-[13px] text-muted-foreground">
              <Lock className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                Managers and your own positions come with the Team plan.
              </span>
              <Link to="/pricing" className="font-semibold text-primary hover:underline">
                See plans
              </Link>
            </div>
          ) : positions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-[18px] py-6 text-[13px] text-muted-foreground">
              None yet. Lead technician, estimator and office are common ones.
            </div>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {positions.map((p) => {
                const held = holders(p.id);
                return (
                  <li key={p.id} className="flex items-start gap-3 px-[18px] py-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold text-foreground">
                        {p.name}
                        <span className="ml-2 font-normal text-faint">
                          {held === 1 ? "1 person" : `${held} people`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">
                        {describePosition(p.permissions)}
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Change ${p.name}`}
                      onClick={() =>
                        setDraft({ ...p, permissions: p.permissions as PositionPermission[] })
                      }
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${p.name}`}
                      title={held ? "Give these people another position first" : undefined}
                      disabled={held > 0 || busyId === p.id}
                      onClick={() => void remove(p)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <PositionDialog
        draft={draft}
        held={draft?.id ? holders(draft.id) : 0}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          onChanged();
        }}
      />
    </div>
  );
}

function PositionDialog({
  draft,
  held,
  onClose,
  onSaved,
}: {
  draft: Draft | null;
  held: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [on, setOn] = useState<PositionPermission[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!draft) return;
    setName(draft.name);
    setOn(draft.permissions);
  }, [draft]);

  const save = async () => {
    setSaving(true);
    try {
      await savePosition({ data: { id: draft?.id, name: name.trim(), permissions: on } });
      toast.success(`${name.trim()} saved`);
      onSaved();
    } catch (e) {
      toast.error(message(e, "Could not save the position"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!draft} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col">
        <DialogHeader>
          <DialogTitle>{draft?.id ? "Change position" : "New position"}</DialogTitle>
          <DialogDescription>
            {held > 0
              ? `${held === 1 ? "1 person has" : `${held} people have`} this position. Changes reach them straight away.`
              : "Billing, company details and deleting for good stay with the owner and admins."}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-1 py-1">
          <div className="space-y-2">
            <Label htmlFor="position-name">Name</Label>
            <Input
              id="position-name"
              value={name}
              maxLength={POSITION_NAME_MAX}
              placeholder="Lead technician"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {!draft?.id && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              Start from
              {(["standard", "manager"] as const).map((role) => (
                <Button
                  key={role}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setOn(startFrom(role))}
                >
                  {role === "manager" ? "Manager" : "Technician"}
                </Button>
              ))}
            </div>
          )}
          <ul className="divide-y divide-border rounded-lg border border-border">
            {POSITION_SWITCHES.map((s) => (
              <li key={s.id} className="flex items-center gap-4 px-3.5 py-2.5">
                <Label htmlFor={`position-${s.id}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block text-sm font-medium">{s.label}</span>
                  {"hint" in s && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {s.hint}
                    </span>
                  )}
                </Label>
                <Switch
                  id={`position-${s.id}`}
                  checked={on.includes(s.id)}
                  onCheckedChange={(next) =>
                    setOn((cur) => (next ? [...cur, s.id] : cur.filter((id) => id !== s.id)))
                  }
                />
              </li>
            ))}
          </ul>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || !name.trim()}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Save position
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
