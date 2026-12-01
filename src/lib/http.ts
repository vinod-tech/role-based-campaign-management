import { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      if (e instanceof z.ZodError) {
        const issue = e.issues[0];
        const path = issue.path.join(".");
        return Response.json({ error: path ? `${path}: ${issue.message}` : issue.message }, { status: 400 });
      }
      console.error(e);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}

export function paging(req: Request, defaultSize = 10) {
  const u = new URL(req.url);
  const page = Math.max(1, parseInt(u.searchParams.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(u.searchParams.get("pageSize") ?? String(defaultSize), 10) || defaultSize));
  const q = (u.searchParams.get("q") ?? "").trim();
  return { u, page, pageSize, q, offset: (page - 1) * pageSize };
}

/** DynamoDB id: 24-char hex string (kept from the ObjectId format). */
export const isId = (v: string) => /^[0-9a-fA-F]{24}$/.test(v);

export async function idFrom(ctx: { params: Promise<{ id: string }> }): Promise<string> {
  const { id } = await ctx.params;
  if (!isId(id)) throw new HttpError(400, "Invalid id");
  return id;
}
