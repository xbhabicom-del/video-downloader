import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { showFailureNotice } from "./sdk-stubs";
import "./theme.css";

// Conservative defaults (same spirit as the hosted version): no
// retry storms — only plain network failures are retried, at most
// twice; a mutation with no error handler of its own shows its
// failure as a short notice at the bottom of the page.
const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (
        mutation.options.onError === undefined &&
        mutation.options.onSettled === undefined
      ) {
        showFailureNotice(error);
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: (failureCount, error) =>
        failureCount < 2 && error instanceof TypeError,
      retryDelay: (attemptIndex) =>
        Math.min(1000 * 2 ** attemptIndex, 8000),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const rootEl = document.querySelector<HTMLElement>(
  "[data-generated-space-root]",
);
if (!rootEl) {
  throw new Error("missing generated space root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
