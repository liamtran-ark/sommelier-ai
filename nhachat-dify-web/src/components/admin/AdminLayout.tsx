"use client";

import { ReactNode } from "react";
import Link from "next/link";
import { Wine, LogOut } from "lucide-react";

// Shared shell for admin pages. Brand-cream background, serif-red title bar,
// optional subtitle, sign-out action on the right.

interface AdminLayoutProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  onSignOut?: () => void;
  backHref?: string;
  children: ReactNode;
}

export function AdminLayout({
  title,
  subtitle,
  actions,
  onSignOut,
  backHref,
  children,
}: AdminLayoutProps) {
  return (
    <main className="min-h-screen bg-brand-cream text-brand-text">
      <div className="max-w-6xl mx-auto px-4 md:px-6 py-6 md:py-8">
        <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-6 md:mb-8">
          <div className="flex items-start gap-3">
            <div className="hidden md:flex w-10 h-10 rounded-xl bg-brand-red text-white items-center justify-center shrink-0 shadow-sm">
              <Wine size={18} strokeWidth={2} />
            </div>
            <div>
              {backHref && (
                <Link
                  href={backHref}
                  className="text-xs text-brand-text-muted hover:text-brand-red transition-colors"
                >
                  ← All conversations
                </Link>
              )}
              <h1 className="font-serif font-black text-brand-red text-2xl md:text-3xl leading-tight mt-0.5">
                {title}
              </h1>
              {subtitle && (
                <p className="text-xs md:text-sm text-brand-text-muted mt-1">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {actions}
            {onSignOut && (
              <button
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs text-brand-text-muted hover:text-brand-red px-2 py-1.5 rounded transition-colors"
                title="Sign out"
              >
                <LogOut size={13} />
                Sign out
              </button>
            )}
          </div>
        </header>

        {children}
      </div>
    </main>
  );
}
