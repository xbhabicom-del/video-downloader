// Typed REST client. Same method names and shapes as the hosted
// version's action client, but each call POSTs its args as JSON to
// /api/<action> and returns the parsed response.
//
// `import type { Actions }` is type-only by design: the client bundle
// never pulls in any server runtime (bun:sqlite, file APIs, etc.).
import type { Actions } from "../../server/src/actions";

type HandlerArgs<F> =
  F extends { handler: (ctx: any, args: infer A) => any } ? A : never;
type HandlerRes<F> =
  F extends { handler: (ctx: any, args: any) => Promise<infer R> } ? R : never;

type Api = {
  [K in keyof Actions]: (
    args: HandlerArgs<Actions[K]>,
  ) => Promise<HandlerRes<Actions[K]>>;
};

async function post(action: string, args: unknown): Promise<any> {
  const res = await fetch(`/api/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(args ?? {}),
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data && typeof data.error === "string" && data.error) {
        message = data.error;
      }
    } catch {
      // keep the default message
    }
    throw new Error(message);
  }
  return res.json();
}

export const api: Api = new Proxy({} as Api, {
  get: (_target, action: string) => (args: unknown) => post(action, args),
}) as Api;

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
export type ApiResponse<T, K extends keyof T> =
  T[K] extends (args: any) => Promise<infer R> ? R : never;
export type ApiRequest<T, K extends keyof T> =
  T[K] extends (args: infer A) => any ? A : never;
