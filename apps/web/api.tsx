import { QueryClient, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
export const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchInterval: 8000 } },
});
export type Session = { token: string; role: string; id: string };
export let session: Session | null = JSON.parse(
  sessionStorage.getItem("session") ?? "null",
);
export function login(user: Session | null) {
  client.clear();
  session = user;
  sessionStorage.setItem("session", JSON.stringify(user));
}
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const r = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + session?.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  if (r.status === 401 && session) {
    login(null);
    location.reload();
  }
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => null))?.error ?? "Service unavailable",
    );
  return r.headers.get("content-type")?.includes("pdf")
    ? ((await r.blob()) as T)
    : await r.json();
}
export function Data<T>({
  path,
  children,
}: {
  path: string;
  children: (value: T) => ReactNode;
}) {
  const q = useQuery({ queryKey: [path], queryFn: () => api<T>(path) });
  if (q.isPending)
    return (
      <div className="animate-pulse bg-slate-200 h-24 rounded" role="status">
        Loading…
      </div>
    );
  if (q.isError)
    return (
      <div role="alert">
        {q.error.message}{" "}
        <button className="secondary" onClick={() => q.refetch()}>
          Retry
        </button>
      </div>
    );
  return children(q.data);
}
export function useAction() {
  const [busy, set] = useState(false),
    [message, show] = useState("");
  async function act(fn: () => Promise<void>, success = "Saved") {
    set(true);
    show("");
    try {
      await fn();
      show(success);
      void client.invalidateQueries();
    } catch (e) {
      show(e instanceof Error ? e.message : "Request failed");
    } finally {
      set(false);
    }
  }
  return {
    act,
    busy,
    notice: message && (
      <div
        role="status"
        className="rounded-md bg-blue-50 text-blue-900 px-4 py-3"
      >
        {message}
      </div>
    ),
  };
}
