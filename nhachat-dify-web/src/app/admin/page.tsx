"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Wine } from "lucide-react";
import { fetchJsonOrThrow } from "@/lib/fetch-json";
import { timeAgo, formatAbsolute } from "@/lib/format-time";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { AdminToolbar, DateRange } from "@/components/admin/AdminToolbar";

type ConversationRow = {
  conversation_id: string;
  started_at: string;
  last_msg_at: string;
  msg_count: number;
  device_id: string | null;
  first_user_msg: string | null;
};

const TOKEN_KEY = "admin-token";

export default function AdminListPage() {
  return (
    <Suspense fallback={<LoadingShell />}>
      <AdminListPageInner />
    </Suspense>
  );
}

function LoadingShell() {
  return (
    <AdminLayout title="Conversations" subtitle="Loading…">
      <div className="text-sm text-brand-text-muted">Loading…</div>
    </AdminLayout>
  );
}

function AdminListPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const deviceFilter = searchParams.get("device");

  const [token, setToken] = useState<string>("");
  const [hasToken, setHasToken] = useState<boolean>(false);
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<Date | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dateRange, setDateRange] = useState<DateRange>("all");

  // Hydrate token from sessionStorage on mount.
  useEffect(() => {
    const saved = sessionStorage.getItem(TOKEN_KEY);
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setToken(saved);
      setHasToken(true);
    }
  }, []);

  // Debounce search input.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 200);
    return () => clearTimeout(id);
  }, [search]);

  // Fetch conversations when authed, or when refreshKey changes.
  useEffect(() => {
    if (!hasToken) return;
    const tokenVal = sessionStorage.getItem(TOKEN_KEY) || "";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    (async () => {
      const result = await fetchJsonOrThrow<{ conversations: ConversationRow[] }>(
        "/api/admin/conversations",
        {
          headers: { Authorization: `Bearer ${tokenVal}` },
          signal: controller.signal,
          cache: "no-store",
        }
      );
      if (controller.signal.aborted) return;
      if (!result.ok) {
        if (result.status === 401) {
          sessionStorage.removeItem(TOKEN_KEY);
          setHasToken(false);
          setToken("");
          setError("Invalid token — please sign in again.");
        } else {
          setError(result.message);
        }
        setLoading(false);
        return;
      }
      setConversations(result.data.conversations || []);
      setLastFetchedAt(new Date());
      setLoading(false);
    })().catch((e: Error) => {
      if (controller.signal.aborted) return;
      setError(e.message || "Unexpected error");
      setLoading(false);
    });
    return () => controller.abort();
  }, [hasToken, refreshKey]);

  const filtered = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase();
    const cutoff = dateRangeCutoff(dateRange);
    return conversations.filter((c) => {
      if (deviceFilter && c.device_id !== deviceFilter) return false;
      if (cutoff && new Date(c.last_msg_at).getTime() < cutoff) return false;
      if (needle) {
        const hay = (c.first_user_msg || "").toLowerCase();
        if (!hay.includes(needle) && !c.conversation_id.toLowerCase().includes(needle)) return false;
      }
      return true;
    });
  }, [conversations, debouncedSearch, dateRange, deviceFilter]);

  function saveToken(e: React.FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    sessionStorage.setItem(TOKEN_KEY, token.trim());
    setHasToken(true);
  }

  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken("");
    setHasToken(false);
    setConversations([]);
  }

  function setDeviceFilter(id: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set("device", id);
    else params.delete("device");
    const q = params.toString();
    router.replace(q ? `/admin?${q}` : "/admin", { scroll: false });
  }

  // Unauthed — show token prompt.
  if (!hasToken) {
    return (
      <main className="min-h-screen bg-brand-cream flex items-center justify-center p-6">
        <form
          onSubmit={saveToken}
          className="w-full max-w-sm bg-white p-6 md:p-8 rounded-2xl border border-brand-border shadow-sm"
        >
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-brand-red text-white flex items-center justify-center shadow-sm">
              <Wine size={18} strokeWidth={2} />
            </div>
            <div>
              <h1 className="font-serif font-black text-brand-red text-xl leading-none">
                Nhà Chát Admin
              </h1>
              <p className="text-xs text-brand-text-muted mt-1">Conversation viewer</p>
            </div>
          </div>
          <label className="block text-xs font-medium text-brand-text-muted mb-1.5">
            Admin token
          </label>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="w-full bg-brand-cream border border-brand-border rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-red transition-colors"
            autoFocus
          />
          <button
            type="submit"
            className="mt-4 w-full wine-gradient text-white rounded-lg px-3 py-2.5 text-sm font-bold tracking-wide hover:shadow-lg hover:shadow-brand-red/20 transition-all active:scale-[0.98]"
          >
            Continue
          </button>
          {error && <p className="mt-3 text-xs text-brand-red">{error}</p>}
        </form>
      </main>
    );
  }

  const subtitle = loading && conversations.length === 0
    ? "Loading conversations…"
    : `${filtered.length} of ${conversations.length} conversation${conversations.length === 1 ? "" : "s"}, most recent 250.`;

  return (
    <AdminLayout title="Conversations" subtitle={subtitle} onSignOut={signOut}>
      <AdminToolbar
        search={search}
        onSearchChange={setSearch}
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        deviceFilter={deviceFilter}
        onClearDeviceFilter={() => setDeviceFilter(null)}
        onRefresh={() => setRefreshKey((n) => n + 1)}
        lastFetchedAt={lastFetchedAt}
        loading={loading}
      />

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-brand-red/5 border border-brand-red/20 text-sm text-brand-red">
          {error}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="p-8 bg-white border border-brand-border rounded-2xl text-center">
          <p className="text-sm text-brand-text-muted">
            {conversations.length === 0
              ? "No conversations yet. Try chatting at the main site first."
              : "No conversations match your filters."}
          </p>
        </div>
      )}

      {filtered.length > 0 && (
        <>
          {/* Desktop table */}
          <div className="hidden md:block bg-white border border-brand-border rounded-2xl overflow-hidden wine-card-shadow">
            <table className="w-full text-sm">
              <thead className="bg-brand-red/5 text-left text-[10px] uppercase tracking-wider text-brand-red">
                <tr>
                  <th className="px-4 py-2.5 font-bold">Time</th>
                  <th className="px-4 py-2.5 font-bold">First user message</th>
                  <th className="px-4 py-2.5 font-bold">Turns</th>
                  <th className="px-4 py-2.5 font-bold">Device</th>
                  <th className="px-4 py-2.5 font-bold"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr
                    key={c.conversation_id}
                    className="border-t border-brand-border/60 hover:bg-brand-cream-sidebar/60 transition-colors"
                  >
                    <td className="px-4 py-3 text-brand-text-muted whitespace-nowrap">
                      <span title={formatAbsolute(c.last_msg_at)}>{timeAgo(c.last_msg_at)}</span>
                    </td>
                    <td
                      className="px-4 py-3 max-w-[420px] truncate text-brand-text"
                      title={c.first_user_msg ?? ""}
                    >
                      {c.first_user_msg ?? (
                        <span className="text-brand-text-muted/70 italic">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-brand-text">{c.msg_count}</td>
                    <td className="px-4 py-3">
                      {c.device_id ? (
                        <button
                          onClick={() => setDeviceFilter(c.device_id)}
                          className="font-mono text-xs text-brand-text-muted hover:text-brand-red hover:bg-brand-red/5 px-1.5 py-0.5 rounded transition-colors"
                          title={`Filter by device ${c.device_id}`}
                        >
                          {c.device_id.slice(0, 8)}
                        </button>
                      ) : (
                        <span className="text-brand-text-muted/60">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/${encodeURIComponent(c.conversation_id)}`}
                        className="inline-flex items-center gap-1 text-sm font-bold text-brand-red hover:gap-2 transition-all"
                      >
                        View
                        <ArrowRight size={13} strokeWidth={2.5} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-2.5">
            {filtered.map((c) => (
              <Link
                key={c.conversation_id}
                href={`/admin/${encodeURIComponent(c.conversation_id)}`}
                className="block bg-white border border-brand-border rounded-2xl p-4 wine-card-shadow hover:border-brand-red/30 transition-colors"
              >
                <div className="flex items-center justify-between text-[11px] text-brand-text-muted mb-1.5">
                  <span title={formatAbsolute(c.last_msg_at)}>{timeAgo(c.last_msg_at)}</span>
                  {c.device_id && (
                    <span className="font-mono">{c.device_id.slice(0, 8)}</span>
                  )}
                </div>
                <p className="text-sm text-brand-text line-clamp-2 mb-2">
                  {c.first_user_msg || <em className="text-brand-text-muted">(no user text)</em>}
                </p>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-brand-text-muted">{c.msg_count} turns</span>
                  <span className="inline-flex items-center gap-1 font-bold text-brand-red">
                    View
                    <ArrowRight size={12} strokeWidth={2.5} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </AdminLayout>
  );
}

function dateRangeCutoff(range: DateRange): number | null {
  if (range === "all") return null;
  const now = new Date();
  if (range === "today") {
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return startOfDay.getTime();
  }
  // "7d"
  return now.getTime() - 7 * 24 * 60 * 60 * 1000;
}
