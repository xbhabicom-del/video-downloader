import { db } from "./db";
import { blobStore } from "./store";

// The action handlers were written against the hosted runtime's
// context object; this is the standalone equivalent. executePrivileged
// just calls the handler directly — there is no worker/host split
// here. invalidateQueries is a no-op: the client polls for fresh
// state instead.
export type Ctx = {
  db: () => typeof db;
  blobs: typeof blobStore;
  executePrivileged: <TArgs, TResult>(
    fn: (args: TArgs) => TResult | Promise<TResult>,
    args: TArgs,
  ) => Promise<TResult>;
  invalidateQueries: () => void;
};

export function makeCtx(): Ctx {
  return {
    db: () => db,
    blobs: blobStore,
    executePrivileged: async (fn, args) => fn(args),
    invalidateQueries: () => {},
  };
}
