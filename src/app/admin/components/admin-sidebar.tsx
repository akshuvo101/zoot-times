"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShoppingBag,
  Tags,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { logoutAction } from "../actions/auth";

const navigation: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "products", label: "Products", icon: Package },
  { id: "categories", label: "Categories", icon: Tags },
  { id: "orders", label: "Orders", icon: ShoppingBag },
  { id: "customers", label: "Customers", icon: Users },
];

export default function AdminSidebar({ activeView, email }: { activeView: string; email?: string }) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  function links(closeDrawer = false) {
    return navigation.map(({ id, label, icon: Icon }) => (
      <Link
        key={id}
        href={`/admin?view=${id}`}
        aria-current={activeView === id ? "page" : undefined}
        onClick={closeDrawer ? () => setDrawerOpen(false) : undefined}
        className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition ${
          activeView === id
            ? "bg-[#d8b66a]/15 font-medium text-[#f1d58f]"
            : "text-[#c6c5c1] hover:bg-white/[0.06] hover:text-white"
        }`}
      >
        <Icon size={18} strokeWidth={1.8} />
        {label}
      </Link>
    ));
  }

  function footer(closeDrawer = false) {
    return (
      <div className="space-y-2 border-t border-white/10 pt-4">
        <Link
          href="/"
          onClick={closeDrawer ? () => setDrawerOpen(false) : undefined}
          className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-[#c6c5c1] hover:bg-white/[0.06] hover:text-white"
        >
          <ArrowUpRight size={18} />
          View storefront
        </Link>
        <form action={logoutAction}>
          <button className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-[#c6c5c1] hover:bg-white/[0.06] hover:text-white">
            <LogOut size={18} />
            Sign out
          </button>
        </form>
      </div>
    );
  }

  return (
    <>
      <aside className="relative z-30 hidden h-full w-52 shrink-0 flex-col bg-[#101720] px-3 py-6 text-white lg:flex">
        <Brand />
        <p className="mb-3 mt-10 px-3 text-[10px] font-semibold uppercase tracking-[1.8px] text-[#898881]">Manage store</p>
        <nav aria-label="Admin navigation" className="admin-sidebar-nav min-h-0 flex-1 space-y-1 overflow-y-auto">{links()}</nav>
        <div className="mt-auto">
          {email && <p className="mb-4 truncate px-3 text-xs text-[#999890]">{email}</p>}
          {footer()}
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#273444] bg-[#101720] px-4 lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open dashboard navigation"
          aria-expanded={drawerOpen}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[#F1F5F9] hover:bg-[#1B2633]"
        >
          <Menu size={21} />
        </button>
        <Brand />
        <form action={logoutAction}>
          <button aria-label="Sign out" className="flex h-11 w-11 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2633]">
            <LogOut size={19} />
          </button>
        </form>
      </header>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label="Close dashboard navigation"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative flex w-[min(84vw,300px)] flex-col bg-[#101720] px-4 py-6 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <Brand />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close dashboard navigation"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <X size={20} />
              </button>
            </div>
            {email && <p className="mt-6 truncate px-3 text-xs text-[#999890]">{email}</p>}
            <p className="mb-3 mt-8 px-3 text-[10px] font-semibold uppercase tracking-[1.8px] text-[#898881]">Manage store</p>
            <nav aria-label="Admin navigation" className="admin-sidebar-nav min-h-0 flex-1 space-y-1 overflow-y-auto">{links(true)}</nav>
            <div className="mt-auto">{footer(true)}</div>
          </aside>
        </div>
      )}
    </>
  );
}

function Brand() {
  return (
    <Link href="/admin?view=overview" className="flex items-center gap-3 px-2 text-white">
      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#d8b66a] font-serif text-sm font-bold text-[#101720]">ZT</span>
      <span>
        <span className="block font-serif text-base font-semibold tracking-[1.5px]">ZOOT TIMES</span>
        <span className="mt-0.5 block text-[9px] uppercase tracking-[1.5px] text-[#94A3B8]">Store</span>
      </span>
    </Link>
  );
}
