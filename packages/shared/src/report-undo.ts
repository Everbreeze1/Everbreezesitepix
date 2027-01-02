/**
 * What a visit to the report editor changed, so leaving can offer "Discard
 * changes" (Aj, 2027-01-02) even though everything saves as it goes.
 *
 * It remembers the old value of each thing touched, the first time it is
 * touched, rather than a copy of the whole report: putting back a whole copy
 * could undo what somebody else changed in the meantime.
 */
type Row = { id: string } & Record<string, unknown>;

/** The public link is its own decision, made on purpose, and is never undone. */
const NOT_UNDONE = new Set(["revoked_at", "allow_download"]);

/** The part of a Supabase client this needs, so the web and the app share it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (table: string) => any };

export class ReportUndo {
  /** Set once discarded: nothing may be written after that. */
  stopped = false;
  private report: Record<string, unknown> = {};
  private sections = new Map<string, Record<string, unknown>>();
  private added = new Set<string>();
  private removed = new Map<string, Row>();
  private writes = new Set<Promise<unknown>>();

  constructor(private onChange: () => void = () => {}) {}

  get changed(): boolean {
    return (
      Object.keys(this.report).length + this.sections.size + this.added.size + this.removed.size > 0
    );
  }

  noteReport(before: object, patch: object): void {
    remember(this.report, before, patch);
    this.onChange();
  }

  noteSection(before: { id: string }, patch: object): void {
    if (this.added.has(before.id)) return;
    const was = this.sections.get(before.id) ?? {};
    remember(was, before, patch);
    if (Object.keys(was).length) this.sections.set(before.id, was);
    this.onChange();
  }

  noteAdded(id: string): void {
    this.added.add(id);
    this.onChange();
  }

  noteRemoved(row: { id: string }): void {
    if (!this.added.delete(row.id)) {
      this.removed.set(row.id, { ...row, ...this.sections.get(row.id) });
      this.sections.delete(row.id);
    }
    this.onChange();
  }

  /** Saved: what is there now is what the next Discard goes back to. */
  accept(): void {
    this.report = {};
    this.sections.clear();
    this.added.clear();
    this.removed.clear();
    this.onChange();
  }

  /** A write on its way. Undoing waits for it, or it would land on top. */
  track<T>(write: Promise<T>): Promise<T> {
    this.writes.add(write);
    const done = () => void this.writes.delete(write);
    write.then(done, done);
    return write;
  }

  /** Put everything back. Throws, still able to try again, if any of it fails. */
  async revert(client: Client, reportId: string): Promise<void> {
    this.stopped = true;
    try {
      await Promise.allSettled([...this.writes]);
      const sections = () => client.from("project_report_sections");
      if (this.added.size)
        check(
          await sections()
            .delete()
            .in("id", [...this.added]),
        );
      if (this.removed.size) check(await sections().upsert([...this.removed.values()]));
      for (const [id, patch] of this.sections) check(await sections().update(patch).eq("id", id));
      if (Object.keys(this.report).length)
        check(await client.from("project_reports").update(this.report).eq("id", reportId));
    } catch (error) {
      this.stopped = false;
      throw error;
    }
    this.accept();
  }
}

function remember(into: Record<string, unknown>, before: object, patch: object): void {
  for (const key of Object.keys(patch)) {
    if (NOT_UNDONE.has(key) || key in into) continue;
    into[key] = (before as Record<string, unknown>)[key] ?? null;
  }
}

function check(result: { error: { message: string } | null }): void {
  if (result.error) throw new Error(result.error.message);
}
