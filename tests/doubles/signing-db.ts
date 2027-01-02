import { randomUUID, createHash } from "node:crypto";
/** Just enough of the Supabase client, over plain arrays, to run signing.ts for real. */
export function fakeDb(userId = "u1") {
  const t: Record<string, any[]> = {
    project_pages: [],
    document_signings: [],
    document_signers: [],
    document_signing_events: [],
    project_document_folders: [],
    projects: [],
    profiles: [],
    photos: [],
  };
  const files: Record<string, Buffer> = {};
  const defaults: Record<string, () => any> = {
    document_signings: () => ({
      status: "out",
      created_at: new Date().toISOString(),
      completed_at: null,
      pdf_path: null,
      projects: { deleted_at: null },
    }),
    document_signers: () => ({
      status: "waiting",
      token: randomUUID(),
      sent_at: null,
      viewed_at: null,
      signed_at: null,
      reminded_at: null,
      ip: null,
      user_agent: null,
      decline_reason: null,
    }),
  };
  const from = (name: string) => {
    let op = "select";
    let payload: any;
    let one = false;
    let n = Infinity;
    const f: ((r: any) => boolean)[] = [];
    const run = () => {
      const rows = (t[name] ??= []);
      if (op === "insert") {
        const list = [payload]
          .flat()
          .map((p: any) => ({ id: randomUUID(), ...(defaults[name]?.() ?? {}), ...p }));
        if (
          name === "document_signings" &&
          rows.some((r) => r.page_id === list[0].page_id && r.status === "out")
        )
          return { data: null, error: { code: "23505", message: "dup" } };
        rows.push(...list);
        return { data: one ? { ...list[0] } : list.map((r: any) => ({ ...r })), error: null };
      }
      const hit = rows.filter((r) => f.every((x) => x(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, payload));
      if (op === "delete") t[name] = rows.filter((r) => !hit.includes(r));
      const out = hit.slice(0, n).map((r) => ({ ...r }));
      return { data: one ? (out[0] ?? null) : out, error: null };
    };
    const o: any = {
      select: () => o,
      insert: (p: any) => ((op = "insert"), (payload = p), o),
      update: (p: any) => ((op = "update"), (payload = p), o),
      delete: () => ((op = "delete"), o),
      eq: (k: string, v: any) => (
        f.push((r) => (k === "pdf->>path" ? r.pdf?.path : r[k]) === v),
        o
      ),
      is: (k: string, v: any) => (f.push((r) => (r[k] ?? null) === v), o),
      in: (k: string, v: any[]) => (f.push((r) => v.includes(r[k])), o),
      ilike: (k: string, v: string) => (
        f.push((r) => String(r[k]).toLowerCase() === v.toLowerCase()),
        o
      ),
      order: () => o,
      limit: (x: number) => ((n = x), o),
      single: () => ((one = true), o),
      maybeSingle: () => ((one = true), o),
      then: (a: any, b: any) => Promise.resolve(run()).then(a, b),
    };
    return o;
  };
  const client: any = {
    from,
    auth: {
      admin: { getUserById: async () => ({ data: { user: { email: "boss@example.com" } } }) },
    },
    rpc: async (_: string, a: any) => {
      const s = t.document_signers.find((r) => r.id === a._signer);
      const g = t.document_signings.find((r) => r.id === s?.signing_id);
      if (
        !g ||
        g.status !== "out" ||
        createHash("sha256").update(g.current_html).digest("hex") !== a._before_sha256 ||
        !["sent", "viewed"].includes(s.status)
      )
        return { data: false, error: null };
      Object.assign(s, {
        status: "signed",
        signed_at: new Date().toISOString(),
        name: a._name,
        consent_text: a._consent,
        ip: a._ip,
        user_agent: a._user_agent,
      });
      g.current_html = a._html;
      return { data: true, error: null };
    },
    storage: {
      from: () => ({
        upload: async (p: string, b: Buffer) => ((files[p] = b), { error: null }),
        download: async (p: string) => ({
          data: files[p] ? new Blob([new Uint8Array(files[p])]) : null,
          error: null,
        }),
        createSignedUrl: async () => ({ data: null }),
        createSignedUrls: async (ps: string[]) => ({
          data: ps.map((p) => ({ signedUrl: `https://files.test/${p}` })),
          error: null,
        }),
        info: async (p: string) =>
          files[p]
            ? { data: { size: files[p].length }, error: null }
            : { data: null, error: { message: "missing" } },
        copy: async (a: string, b: string) => ((files[b] = files[a]), { error: null }),
        remove: async (ps: string[]) => (ps.forEach((p) => delete files[p]), { error: null }),
      }),
    },
  };
  return { t, files, client, ctx: { supabase: client, userId, claims: {} } as any };
}
