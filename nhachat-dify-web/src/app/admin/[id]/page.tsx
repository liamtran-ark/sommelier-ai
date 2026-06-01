"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Copy, Check, Clock, User, Wine, Hash } from "lucide-react";
import { fetchJsonOrThrow } from "@/lib/fetch-json";
import { formatAbsolute, formatDuration, timeAgo } from "@/lib/format-time";
import { conversationToMarkdown } from "@/lib/transcript-export";
import { AdminLayout } from "@/components/admin/AdminLayout";
import WineCard, { WineProduct } from "@/components/chat/WineCard";

type MessageRow = {
  id: number;
  msg_num: number;
  role: "user" | "assistant" | "elicitation" | "product_card";
  content: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  device_id: string | null;
};

const TOKEN_KEY = "admin-token";

export default function AdminTranscriptPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = decodeURIComponent(params?.id ?? "");

  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) {
      router.replace("/admin");
      return;
    }
    if (!id) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    const controller = new AbortController();
    (async () => {
      const result = await fetchJsonOrThrow<{ messages: MessageRow[] }>(
        `/api/admin/conversations/${encodeURIComponent(id)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
          cache: "no-store",
        }
      );
      if (controller.signal.aborted) return;
      if (!result.ok) {
        if (result.status === 401) {
          sessionStorage.removeItem(TOKEN_KEY);
          router.replace("/admin");
          return;
        }
        setError(result.message);
        setLoading(false);
        return;
      }
      setMessages(result.data.messages || []);
      setLoading(false);
    })().catch((e: Error) => {
      if (controller.signal.aborted) return;
      setError(e.message || "Unexpected error");
      setLoading(false);
    });
    return () => controller.abort();
  }, [id, router]);

  const deviceId = useMemo(() => messages[0]?.device_id ?? null, [messages]);
  const startedAt = messages[0]?.created_at;
  const endedAt = messages[messages.length - 1]?.created_at;
  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of messages) counts[m.role] = (counts[m.role] || 0) + 1;
    return counts;
  }, [messages]);

  async function copyTranscript() {
    try {
      const md = conversationToMarkdown(messages, { conversationId: id, deviceId });
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      console.error("Copy failed:", e);
      setError("Copy failed — clipboard may be unavailable.");
    }
  }

  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY);
    router.replace("/admin");
  }

  const actions = (
    <button
      onClick={copyTranscript}
      disabled={messages.length === 0}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-white border border-brand-border rounded-lg hover:border-brand-red hover:text-brand-red transition-colors disabled:opacity-50 text-brand-text-muted"
    >
      {copied ? (
        <>
          <Check size={13} className="text-brand-red" />
          <span className="text-brand-red">Copied</span>
        </>
      ) : (
        <>
          <Copy size={13} />
          Copy transcript
        </>
      )}
    </button>
  );

  const subtitle = loading
    ? "Loading conversation…"
    : `${messages.length} message${messages.length === 1 ? "" : "s"} · ${startedAt ? timeAgo(startedAt) : ""}`;

  return (
    <AdminLayout
      title="Conversation"
      subtitle={subtitle}
      actions={actions}
      onSignOut={signOut}
      backHref="/admin"
    >
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-brand-red/5 border border-brand-red/20 text-sm text-brand-red">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-6">
        <div className="space-y-3 order-2 md:order-1">
          {loading && messages.length === 0 && (
            <div className="text-sm text-brand-text-muted">Loading…</div>
          )}
          {!loading && messages.length === 0 && !error && (
            <div className="p-8 bg-white border border-brand-border rounded-2xl text-center">
              <p className="text-sm text-brand-text-muted">No messages in this conversation.</p>
            </div>
          )}
          {messages.map((m) => (
            <MessageRowView key={m.id} m={m} />
          ))}
        </div>

        <aside className="order-1 md:order-2">
          <div className="md:sticky md:top-6 bg-white border border-brand-border rounded-2xl p-4 wine-card-shadow">
            <h2 className="font-serif font-black text-brand-red text-sm uppercase tracking-wider mb-3">
              Summary
            </h2>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-brand-text-muted">
                  <Clock size={12} /> Started
                </dt>
                <dd className="font-medium text-brand-text" title={startedAt ? formatAbsolute(startedAt) : ""}>
                  {startedAt ? formatAbsolute(startedAt) : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-brand-text-muted">
                  <Clock size={12} /> Ended
                </dt>
                <dd className="font-medium text-brand-text" title={endedAt ? formatAbsolute(endedAt) : ""}>
                  {endedAt ? formatAbsolute(endedAt) : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-brand-text-muted">Duration</dt>
                <dd className="font-medium text-brand-text">
                  {startedAt && endedAt ? formatDuration(startedAt, endedAt) : "—"}
                </dd>
              </div>
            </dl>

            <div className="mt-4 pt-4 border-t border-brand-border/70">
              <div className="text-[10px] uppercase tracking-wider text-brand-text-muted font-bold mb-2">
                Turns by role
              </div>
              <ul className="space-y-1.5 text-xs">
                <RoleRow icon={<User size={12} />} label="user" count={roleCounts.user || 0} />
                <RoleRow icon={<Wine size={12} />} label="assistant" count={roleCounts.assistant || 0} />
                <RoleRow icon={<Hash size={12} />} label="elicitation" count={roleCounts.elicitation || 0} />
                <RoleRow icon={<Hash size={12} />} label="product_card" count={roleCounts.product_card || 0} />
              </ul>
            </div>

            {deviceId && (
              <div className="mt-4 pt-4 border-t border-brand-border/70">
                <div className="text-[10px] uppercase tracking-wider text-brand-text-muted font-bold mb-2">
                  Device
                </div>
                <p className="font-mono text-[11px] text-brand-text break-all leading-relaxed">
                  {deviceId}
                </p>
                <Link
                  href={`/admin?device=${encodeURIComponent(deviceId)}`}
                  className="inline-flex items-center gap-1 mt-2 text-xs font-bold text-brand-red hover:gap-2 transition-all"
                >
                  All conversations from this device →
                </Link>
              </div>
            )}

            <div className="mt-4 pt-4 border-t border-brand-border/70">
              <div className="text-[10px] uppercase tracking-wider text-brand-text-muted font-bold mb-2">
                Conversation ID
              </div>
              <p className="font-mono text-[11px] text-brand-text break-all leading-relaxed">
                {id}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </AdminLayout>
  );
}

function RoleRow({ icon, label, count }: { icon: React.ReactNode; label: string; count: number }) {
  return (
    <li className="flex items-center justify-between">
      <span className="flex items-center gap-1.5 text-brand-text-muted">
        {icon}
        {label}
      </span>
      <span className="font-mono font-medium text-brand-text">{count}</span>
    </li>
  );
}

function MessageRowView({ m }: { m: MessageRow }) {
  const gutter = (
    <div className="mt-1 text-[10px] text-brand-text-muted/80 font-mono">
      #{m.msg_num} · <span title={formatAbsolute(m.created_at)}>{timeAgo(m.created_at)}</span>
    </div>
  );

  if (m.role === "user") {
    return (
      <div className="flex flex-col items-end">
        <div className="max-w-[85%] rounded-2xl px-4 py-2.5 bg-brand-red text-white whitespace-pre-wrap shadow-sm">
          {m.content}
        </div>
        {gutter}
      </div>
    );
  }

  if (m.role === "assistant") {
    return (
      <div className="flex flex-col items-start">
        <div className="max-w-[85%] rounded-2xl px-4 py-2.5 bg-white border border-brand-border whitespace-pre-wrap text-brand-text">
          {m.content}
        </div>
        {gutter}
      </div>
    );
  }

  if (m.role === "elicitation") {
    const payload = (m.metadata as {
      payload?: {
        question?: string;
        options?: { label: string; value: string }[];
        question_type?: string;
      };
    } | null)?.payload;
    return (
      <div className="flex flex-col items-start">
        <div className="max-w-[85%] rounded-xl border border-dashed border-brand-gold/60 bg-brand-gold/10 px-4 py-3 text-sm text-brand-text">
          <div className="text-[10px] uppercase tracking-wider text-brand-red/80 font-bold mb-1.5">
            Elicitation · {payload?.question_type ?? "?"}
          </div>
          <div className="font-medium">{payload?.question ?? m.content}</div>
          {payload?.options && payload.options.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-brand-text-muted">
              {payload.options.map((o, i) => (
                <li key={i}>
                  <span className="font-medium text-brand-text">{o.label}</span>
                  {o.value !== o.label && <span className="text-brand-text-muted"> — {o.value}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {gutter}
      </div>
    );
  }

  // product_card
  const card = (m.metadata as { card?: unknown } | null)?.card;
  const wineProduct = asWineProduct(card);
  return (
    <div className="flex flex-col items-start w-full md:max-w-[85%]">
      <div className="w-full">
        {wineProduct ? (
          <WineCard product={wineProduct} />
        ) : (
          <div className="rounded-xl border border-dashed border-brand-teal/50 bg-brand-teal/5 px-4 py-3 text-xs text-brand-text-muted">
            <div className="text-[10px] uppercase tracking-wider text-brand-teal font-bold mb-1">
              Product card (unparsed)
            </div>
            <pre className="whitespace-pre-wrap font-mono text-[11px] text-brand-text">
              {JSON.stringify(card, null, 2)}
            </pre>
          </div>
        )}
      </div>
      {gutter}
    </div>
  );
}

function asWineProduct(card: unknown): WineProduct | null {
  if (!card || typeof card !== "object") return null;
  const c = card as Record<string, unknown>;
  if (typeof c.name !== "string" || typeof c.price !== "string" || typeof c.link !== "string") {
    return null;
  }
  return {
    name: c.name,
    price: c.price,
    link: c.link,
    image: typeof c.image === "string" ? c.image : undefined,
    type: typeof c.type === "string" ? c.type : undefined,
    description: typeof c.description === "string" ? c.description : undefined,
    origin: typeof c.origin === "string" ? c.origin : undefined,
    pairings: Array.isArray(c.pairings) ? (c.pairings as string[]) : undefined,
    reasoning: typeof c.reasoning === "string" ? c.reasoning : undefined,
  };
}
