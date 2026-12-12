"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { LogOut, PanelLeft, Plus, Settings, X } from "lucide-react";
import { cn } from "cn";
import { JoinWorkspaceDialog } from "@/components/app/join-workspace-dialog";
import { CreateWorkspaceDialog } from "@/components/dashboard/create-workspace-dialog";
import { Button } from "@/components/ui/button";
import { createBrowserClient } from "@/lib/supabase/browser";
import type { WorkspaceSummary } from "@/lib/workspaces/queries";

/** Width bounds and default for the resizable sidebar (spec §2). */
const MIN_WIDTH = 200;
const MAX_WIDTH = 420;
const DEFAULT_WIDTH = 256;

/** localStorage keys for width + minimized persistence (spec §2). */
const WIDTH_KEY = "ohmyspec.sidebar.width";
const MINIMIZED_KEY = "ohmyspec.sidebar.minimized";

/** Tailwind's lg breakpoint: desktop = in-flow aside, below = drawer. */
const DESKTOP_QUERY = "(min-width: 64rem)";

interface SidebarPrefs {
  width: number;
  minimized: boolean;
}

/*
 * Width + minimized state live in localStorage — an external store — so
 * they are read through useSyncExternalStore instead of setState inside an
 * effect (forbidden by the React compiler lint, and it would also risk a
 * hydration mismatch). A module-level cache keeps the snapshot stable
 * between calls; writes go through writePrefs so handlers stay the only
 * mutation path.
 */
const SERVER_PREFS: SidebarPrefs = { width: DEFAULT_WIDTH, minimized: false };
let cachedPrefs: SidebarPrefs | null = null;
const prefListeners = new Set<() => void>();

function readPrefs(): SidebarPrefs {
  if (!cachedPrefs) {
    const storedWidth = Number(window.localStorage.getItem(WIDTH_KEY));
    cachedPrefs = {
      width:
        storedWidth >= MIN_WIDTH && storedWidth <= MAX_WIDTH
          ? storedWidth
          : DEFAULT_WIDTH,
      minimized: window.localStorage.getItem(MINIMIZED_KEY) === "1",
    };
  }
  return cachedPrefs;
}

function writePrefs(patch: Partial<SidebarPrefs>): void {
  cachedPrefs = { ...readPrefs(), ...patch };
  window.localStorage.setItem(WIDTH_KEY, String(cachedPrefs.width));
  window.localStorage.setItem(MINIMIZED_KEY, cachedPrefs.minimized ? "1" : "0");
  prefListeners.forEach((listener) => listener());
}

function subscribePrefs(listener: () => void): () => void {
  prefListeners.add(listener);
  // Cross-tab sync: the storage event only fires in tabs that did not write.
  const onStorage = () => {
    cachedPrefs = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    prefListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function clampWidth(value: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value));
}

function subscribeIsMobile(callback: () => void): () => void {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/**
 * App shell sidebar (spec §2): resizable via a pointer-drag handle on the
 * right edge (clamped 200-420px), minimizable (panel button or Ctrl/Cmd+B)
 * and restored via the always-visible fixed reveal button, with width +
 * minimized state persisted in localStorage. The first paint renders the
 * SSR default (desktop, expanded, 256px); the client snapshot applies right
 * after hydration — the small flash is accepted by design over cookie-based
 * SSR persistence. Below the lg breakpoint the same content renders as a
 * fixed overlay drawer with a backdrop.
 */
export function AppSidebar({
  workspaces,
  userName,
}: {
  workspaces: WorkspaceSummary[];
  userName: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const prefs = useSyncExternalStore(subscribePrefs, readPrefs, () => SERVER_PREFS);
  const isMobile = useSyncExternalStore(
    subscribeIsMobile,
    () => !window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resizeStart, setResizeStart] = useState<{ x: number; width: number } | null>(
    null,
  );

  // One keydown listener for both form factors (spec §2).
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        if (isMobile) setMobileOpen((open) => !open);
        else writePrefs({ minimized: !prefs.minimized });
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobile, prefs.minimized]);

  // setPointerCapture keeps move/up events on the handle while dragging.
  function handleResizeStart(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizeStart({ x: event.clientX, width: prefs.width });
  }
  function handleResizeMove(event: React.PointerEvent<HTMLDivElement>) {
    if (resizeStart) {
      writePrefs({ width: clampWidth(resizeStart.width + event.clientX - resizeStart.x) });
    }
  }
  function handleResizeEnd() {
    setResizeStart(null);
  }

  // Sign-out logic relocated verbatim from app-header.tsx (spec §2).
  async function handleSignOut() {
    const supabase = createBrowserClient();
    await supabase.auth.signOut();
    router.push("/auth/login");
    router.refresh();
  }

  const showAside = isMobile ? mobileOpen : !prefs.minimized;
  const showReveal = isMobile ? !mobileOpen : prefs.minimized;

  return (
    <>
      {showReveal && (
        <Button
          variant="outline"
          size="icon-sm"
          className="fixed top-3 left-3 z-40"
          aria-label="Tampilkan sidebar"
          onClick={() =>
            isMobile ? setMobileOpen(true) : writePrefs({ minimized: false })
          }
        >
          <PanelLeft />
        </Button>
      )}
      {showAside && (
        <>
          {isMobile && (
            <div
              className="fixed inset-0 z-40 bg-black/10"
              aria-hidden="true"
              onClick={() => setMobileOpen(false)}
            />
          )}
          <aside
            className={cn(
              "flex h-dvh w-[var(--app-sidebar-width)] flex-col border-r bg-[var(--sheet-sunk)]",
              isMobile
                ? "fixed inset-y-0 left-0 z-50 max-w-[calc(100vw-3rem)]"
                : "sticky top-0 shrink-0",
            )}
            style={{ "--app-sidebar-width": `${prefs.width}px` } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-3">
              <Link
                href="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="font-heading text-sm font-bold tracking-wide uppercase"
              >
                OhmySpec
              </Link>
              {isMobile ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Tutup sidebar"
                  onClick={() => setMobileOpen(false)}
                >
                  <X />
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Sembunyikan sidebar"
                  onClick={() => writePrefs({ minimized: true })}
                >
                  <PanelLeft />
                </Button>
              )}
            </div>

            <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
              <Link
                href="/dashboard"
                aria-current={pathname === "/dashboard" ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "block rounded-md px-2.5 py-1.5 text-sm hover:bg-muted hover:text-foreground",
                  pathname === "/dashboard"
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground",
                )}
              >
                Beranda
              </Link>

              <div className="flex items-center justify-between pt-4 pb-1">
                <span className="type-label text-muted-foreground">Workspace</span>
                <CreateWorkspaceDialog
                  trigger={
                    <Button variant="ghost" size="xs">
                      <Plus />
                      Buat
                    </Button>
                  }
                />
              </div>

              {workspaces.map((workspace) => {
                const href = `/w/${workspace.id}`;
                const isActive = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={workspace.id}
                    href={href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "relative block truncate rounded-md px-2.5 py-1.5 text-sm hover:bg-muted hover:text-foreground",
                      isActive
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {isActive && (
                      // Active marker: real state (current workspace), not
                      // decoration — explicitly allowed by spec §2.
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-[var(--cobalt)]"
                      />
                    )}
                    {workspace.name}
                  </Link>
                );
              })}

              <div className="pt-2">
                <JoinWorkspaceDialog />
              </div>
            </nav>

            <div className="space-y-1 border-t px-3 py-3">
              {userName && (
                <p className="truncate px-1 text-sm font-medium">{userName}</p>
              )}
              <Link
                href="/settings"
                aria-current={pathname === "/settings" ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "relative flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-muted hover:text-foreground",
                  pathname === "/settings"
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {pathname === "/settings" && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-[var(--cobalt)]"
                  />
                )}
                <Settings className="h-4 w-4" />
                Pengaturan Akun
              </Link>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={handleSignOut}
              >
                <LogOut />
                Keluar
              </Button>
            </div>

            {!isMobile && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Ubah lebar sidebar"
                className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-muted"
                onPointerDown={handleResizeStart}
                onPointerMove={handleResizeMove}
                onPointerUp={handleResizeEnd}
                onPointerCancel={handleResizeEnd}
              />
            )}
          </aside>
        </>
      )}
    </>
  );
}
