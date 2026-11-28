import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CheckCircle2, Clock3, Eye, Package, Plus, Search, ShoppingBag } from "lucide-react";
import type { ReactNode } from "react";
import { adminCount, adminRequest, getAdminSession } from "@/lib/supabase/server";
import { getAdminProductPage, ADMIN_PRODUCT_PAGE_SIZE } from "@/lib/admin/product-list";
import AdminSidebar from "./components/admin-sidebar";
import { StatusBadge, Thumbnail } from "./components/product-card";
import ProductManager from "./components/product-manager";
import ProductForm from "./components/product-form";
import { CategoryEditor, EmptyState, OrderStatusControl } from "./components/admin-controls";

export const metadata = { title: "Store dashboard | Zoot Times", robots: { index: false, follow: false } };

type View = "overview" | "products" | "categories" | "orders" | "customers";
type ProductRow = {
  id: string;
  name: string;
  slug: string;
  category: string;
  price: number;
  compare_at_price: number | null;
  tag: "Featured" | "Best Seller" | "New" | null;
  stock: number;
  active: boolean;
  is_featured: boolean;
  description: string;
  full_description: string;
  image: string;
  created_at: string;
};
type CategoryRow = { id: string; name: string; short_name: string; slug: string; subtitle: string; image: string; active: boolean; sort_order: number };
type ProductOption = { name: string; slug: string };
type OrderRow = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  shipping_address: Record<string, unknown>;
  total: number;
  payment_method: string;
  payment_status: string;
  status: string;
  created_at: string;
};
type OrderItemRow = { order_id: string; product_name: string; quantity: number; unit_price: number };
type DashboardStats = { order_count: number; pending_orders: number; paid_revenue: number };
type CustomerRow = { name: string; email: string; phone: string; address: string; orderCount: number; lastOrder: string };
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const pageSize = ADMIN_PRODUCT_PAGE_SIZE;
const money = (value: number) => `৳${Number(value || 0).toLocaleString("en-BD")}`;
const viewTitles: Record<View, { title: string; description: string }> = {
  overview: { title: "Overview", description: "A quick look at how your store is doing." },
  products: { title: "Products", description: "Manage the products shown in your storefront." },
  categories: { title: "Categories", description: "Organize products into easy-to-browse collections." },
  orders: { title: "Orders", description: "Review customer orders and keep each one moving." },
  customers: { title: "Customers", description: "Contact details collected with customer orders." },
};

function valueOf(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function safeSearch(value: string) {
  return value.trim().replace(/[^\p{L}\p{N} _@.+-]/gu, "").slice(0, 80);
}

function pageNumber(value: string) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 100000) : 1;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "The store data could not be loaded.";
}

export default async function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const requestedView = valueOf(params.view);
  const view: View = Object.keys(viewTitles).includes(requestedView) ? requestedView as View : "overview";
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  const title = viewTitles[view];
  const page = pageNumber(valueOf(params.page));
  const search = safeSearch(valueOf(params.q));
  let content: ReactNode;

  if (view === "overview") {
    content = await renderOverview();
  } else if (view === "products") {
    content = await renderProducts({
      page,
      productSlug: valueOf(params.product),
      category: valueOf(params.category),
      status: valueOf(params.status),
      editId: valueOf(params.edit),
      showForm: valueOf(params.form) === "add" || Boolean(valueOf(params.edit)),
      form: valueOf(params.form),
      refreshKey: valueOf(params.notice),
    });
  } else if (view === "categories") {
    content = await renderCategories();
  } else if (view === "orders") {
    content = await renderOrders({ page, search, status: valueOf(params.status) });
  } else {
    content = await renderCustomers(search);
  }

  return (
    <div className="admin-theme admin-shell min-h-dvh bg-[#0B0F14] text-[#F1F5F9] lg:flex lg:items-start">
      <AdminSidebar activeView={view} email={session.user.email} />
      <div className="min-w-0 flex-1 lg:flex lg:h-full lg:min-h-0 lg:flex-col">
        <div className="hidden h-12 shrink-0 items-center justify-end gap-3 border-b border-[#273444] bg-[#101720] px-5 lg:flex">
          <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-[#d8b66a]/20 text-xs font-semibold text-[#ead6a5]">
            {(session.user.email ?? "ZT").slice(0, 1).toUpperCase()}
          </span>
          <span className="text-xs text-[#cbd5e1]">{session.user.email}</span>
        </div>
        <main className="mx-auto w-full max-w-[1500px] px-4 py-6 pb-10 sm:px-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-5 lg:py-0">
          {view === "overview" ? (
            <DashboardIntro title={title.title} description={title.description} />
          ) : (
            <header className="mb-7 flex flex-wrap items-end justify-between gap-4 lg:pt-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[1.7px] text-[#9a792b]">ZOOT TIMES / STORE</p>
                <h1 className="mt-2 font-serif text-3xl font-normal tracking-tight text-[#25241f] sm:text-4xl">{title.title}</h1>
                <p className="mt-2 text-sm text-[#706e66]">{title.description}</p>
              </div>
              {view === "products" && !valueOf(params.form) && !valueOf(params.edit) && (
                <Link href="/admin?view=products&form=add" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#282720] px-4 text-sm font-semibold text-white hover:bg-[#3a382e]">
                  <Plus size={17} /> Add product
                </Link>
              )}
            </header>
          )}
          {valueOf(params.notice) === "saved" && <Notice>Product saved successfully.</Notice>}
          {valueOf(params.notice) === "image-cleanup" && <Notice>Product saved, but its previous image could not be removed from storage.</Notice>}
          {content}
        </main>
      </div>
    </div>
  );
}

function DashboardIntro({ title, description }: { title: string; description: string }) {
  return (
    <section className="admin-dashboard-hero relative isolate -mx-4 -mt-6 mb-5 flex min-h-[150px] items-center overflow-hidden border-b border-[#273444] sm:-mx-6 lg:-mx-5 lg:mt-0">
      <div aria-hidden="true" className="absolute inset-y-0 right-0 w-[72%]">
        <Image
          src="/images/banners/watch-background.png"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 60vw, 100vw"
          className="object-cover object-[center_44%] opacity-65"
        />
      </div>
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-[#0B0F14] via-[#0B0F14]/85 to-[#0B0F14]/10" />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-[#0B0F14]/50 to-transparent" />
      <div className="relative z-10 px-5 py-5 sm:px-8 lg:px-8">
        <p className="text-[11px] font-semibold uppercase tracking-[1.8px] text-[#d8b66a]">ZOOT TIMES / STORE</p>
        <h1 className="mt-1 font-serif text-4xl font-normal leading-none tracking-tight text-[#f2ede3] sm:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-[#d5d0c6]">{description}</p>
        <span aria-hidden="true" className="mt-2 block h-px w-16 bg-[#d8b66a]" />
      </div>
    </section>
  );
}

async function renderOverview() {
  try {
    const [stats, orders, recentProducts, productCount, activeProductCount] = await Promise.all([
      adminRequest("rpc/admin_dashboard_stats", { method: "POST", body: "{}" }) as Promise<DashboardStats[]>,
      adminRequest("orders?select=id,order_number,customer_name,customer_email,customer_phone,shipping_address,total,payment_method,payment_status,status,created_at&order=created_at.desc&limit=5") as Promise<OrderRow[]>,
      adminRequest("products?select=id,name,slug,category,price,stock,active,is_featured,image,created_at&order=created_at.desc&limit=5") as Promise<ProductRow[]>,
      adminCount("products?select=id"),
      adminCount("products?select=id&active=eq.true"),
    ]);
    const items = await getOrderItems(orders);
    const summary = stats[0] ?? { order_count: 0, pending_orders: 0, paid_revenue: 0 };
    return (
      <>
        <section aria-label="Store metrics" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Total Products" value={productCount.toLocaleString("en-BD")} icon="products" />
          <StatCard label="Active Products" value={activeProductCount.toLocaleString("en-BD")} icon="active" />
          <StatCard label="Total Orders" value={summary.order_count.toLocaleString("en-BD")} icon="orders" />
          <StatCard label="Pending Orders" value={summary.pending_orders.toLocaleString("en-BD")} icon="pending" />
        </section>

        <section className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,2.4fr)_minmax(280px,1fr)]">
          <div className="admin-panel rounded-xl border border-[#e7e4dc] bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="font-serif text-lg font-semibold text-[#282720]">Recent orders</h2><p className="mt-1 text-xs text-[#77746d]">Latest customer activity</p></div>
              <Link href="/admin?view=orders" className="min-h-11 inline-flex items-center gap-1 text-sm font-medium text-[#80621f] hover:text-[#5c4515]">View all orders <ArrowRight size={15} /></Link>
            </div>
            {orders.length ? <OrderList orders={orders} items={items} overview /> : <div className="mt-4"><EmptyState title="No orders yet" detail="New customer orders will appear here." /></div>}
          </div>

          <div className="admin-panel rounded-xl border border-[#e7e4dc] bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="font-serif text-lg font-semibold text-[#282720]">Recently added</h2><p className="mt-1 text-xs text-[#77746d]">Latest products in your catalogue</p></div>
              <Link href="/admin?view=products" className="min-h-11 inline-flex items-center gap-1 text-sm font-medium text-[#80621f] hover:text-[#5c4515]">View all <ArrowRight size={15} /></Link>
            </div>
            {recentProducts.length ? (
              <div className="mt-4 divide-y divide-[#eeece6]">
                {recentProducts.map((product) => <RecentProduct key={product.id} product={product} />)}
              </div>
            ) : <div className="mt-4"><EmptyState title="Your catalogue is ready" detail="Add your first product to get started." action={<Link href="/admin?view=products&form=add" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#282720] px-4 text-sm font-medium text-white"><Plus size={16} /> Add product</Link>} /></div>}
          </div>
        </section>

        <section className="admin-panel mt-5 rounded-xl border border-[#e7e4dc] bg-white p-5 shadow-sm">
          <h2 className="font-serif text-lg font-semibold text-[#282720]">Quick actions</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            <QuickAction href="/admin?view=products&form=add" icon="plus" label="Add new product" />
            <QuickAction href="/admin?view=products" icon="products" label="Manage products" />
            <QuickAction href="/admin?view=orders" icon="orders" label="View orders" />
          </div>
        </section>
      </>
    );
  } catch (error) {
    return <DataError message={errorText(error)} />;
  }
}

async function renderProducts({ page, productSlug, category, status, editId, showForm, form, refreshKey }: { page: number; productSlug: string; category: string; status: string; editId: string; showForm: boolean; form: string; refreshKey: string }) {
  try {
    const [categories, productOptions] = await Promise.all([
      adminRequest("categories?select=id,name,short_name,slug,subtitle,image,active,sort_order&order=sort_order.asc,name.asc") as Promise<CategoryRow[]>,
      adminRequest("products?select=name,slug&order=name.asc&limit=1000") as Promise<ProductOption[]>,
    ]);
    const safeCategory = categories.some((item) => item.slug === category) ? category : "";
    const safeStatus: "" | "active" | "inactive" = ["active", "inactive"].includes(status) ? status as "active" | "inactive" : "";
    const safeProductSlug = productOptions.some((item) => item.slug === productSlug) ? productSlug : "";
    const initialFilters = { productSlug: safeProductSlug, category: safeCategory, status: safeStatus };
    const initialPage = await getAdminProductPage({ ...initialFilters, page });
    let editing: ProductRow | undefined;
    if (showForm && editId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(editId)) {
      const selected = await adminRequest(`products?select=id,name,slug,category,price,compare_at_price,tag,stock,active,is_featured,description,full_description,image,created_at&id=eq.${editId}`) as ProductRow[];
      editing = selected[0];
    }

    return (
      <div className="space-y-5">
        {showForm && (
          <section className="admin-panel rounded-xl border border-[#273444] bg-[#151E29] p-4 shadow-sm sm:p-6">
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-[#F1F5F9]">{editing ? "Edit product" : "Add a product"}</h2>
              <p className="mt-1 text-sm text-[#94A3B8]">Add clear product details so customers know what they are buying.</p>
            </div>
            {editId && !editing ? <DataError message="That product could not be found." /> : <ProductForm categories={categories.filter((item) => item.active || item.slug === editing?.category)} product={editing} />}
          </section>
        )}
        <ProductManager
          key={`${refreshKey}:${form}:${editId}:${initialPage.currentPage}:${initialFilters.productSlug}:${initialFilters.category}:${initialFilters.status}:${initialPage.products.map((item) => `${item.id}:${item.updated_at}`).join("|")}`}
          categories={categories.map(({ name, slug }) => ({ name, slug }))}
          productOptions={productOptions}
          initialPage={initialPage}
          initialFilters={initialFilters}
          form={form === "add" ? form : ""}
          editId={editId}
        />
      </div>
    );
  } catch (error) {
    return <DataError message={errorText(error)} />;
  }
}

async function renderCategories() {
  try {
    const categories = await adminRequest("categories?select=id,name,short_name,slug,subtitle,image,active,sort_order&order=sort_order.asc,name.asc") as CategoryRow[];
    return <CategoryEditor categories={categories} />;
  } catch (error) {
    return <DataError message={errorText(error)} />;
  }
}

async function renderOrders({ page, search, status }: { page: number; search: string; status: string }) {
  try {
    const safeStatus = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "refunded"].includes(status) ? status : "";
    const query = new URLSearchParams({
      select: "id,order_number,customer_name,customer_email,customer_phone,shipping_address,total,payment_method,payment_status,status,created_at",
      order: "created_at.desc",
      limit: String(pageSize + 1),
      offset: String((page - 1) * pageSize),
    });
    if (safeStatus) query.set("status", `eq.${safeStatus}`);
    if (search) query.set("or", `(order_number.ilike.*${search}*,customer_name.ilike.*${search}*,customer_email.ilike.*${search}*,customer_phone.ilike.*${search}*)`);
    const rows = await adminRequest(`orders?${query.toString()}`) as OrderRow[];
    const orders = rows.slice(0, pageSize);
    const items = await getOrderItems(orders);
    return (
      <section className="admin-panel rounded-xl border border-[#e7e4dc] bg-white p-4 shadow-sm sm:p-5">
        <form method="get" action="/admin" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(200px,1fr)_200px_auto]">
          <input type="hidden" name="view" value="orders" />
          <label className="relative block"><span className="sr-only">Search orders or customer details</span><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" /><input name="q" defaultValue={search} placeholder="Search reference, name, email, phone…" className="admin-input pl-9" /></label>
          <label><span className="sr-only">Filter by order status</span><select name="status" defaultValue={safeStatus} className="admin-input"><option value="">All statuses</option>{["pending","confirmed","processing","shipped","delivered","cancelled","refunded"].map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}</select></label>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-1"><button className="min-h-11 flex-1 rounded-lg bg-[#282720] px-4 text-sm font-medium text-white">Filter</button><Link href="/admin?view=orders" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#d6d2c8] px-3 text-sm text-[#55534c]">Clear</Link></div>
        </form>
        <p className="mt-5 border-t border-[#eeece6] pt-4 text-sm text-[#706e66]">{orders.length}{rows.length > pageSize ? "+" : ""} orders · Page {page}</p>
        {!orders.length ? <div className="mt-4"><EmptyState title="No orders found" detail="Orders will appear here when the store has order records." /></div> : <div className="mt-3"><OrderList orders={orders} items={items} /></div>}
        {(page > 1 || rows.length > pageSize) && <div className="mt-5 flex justify-between border-t border-[#eeece6] pt-4">{page > 1 ? <PageLink view="orders" page={page - 1} search={search} status={safeStatus} label="Previous" /> : <span />}{rows.length > pageSize && <PageLink view="orders" page={page + 1} search={search} status={safeStatus} label="Next" />}</div>}
      </section>
    );
  } catch (error) {
    return <DataError message={errorText(error)} />;
  }
}

async function renderCustomers(search: string) {
  try {
    const query = new URLSearchParams({
      select: "id,customer_name,customer_email,customer_phone,shipping_address,created_at",
      order: "created_at.desc",
      limit: "1000",
    });
    if (search) query.set("or", `(customer_name.ilike.*${search}*,customer_email.ilike.*${search}*,customer_phone.ilike.*${search}*)`);
    const orders = await adminRequest(`orders?${query.toString()}`) as OrderRow[];
    const unique = new Map<string, CustomerRow>();
    for (const order of orders) {
      const email = order.customer_email?.trim().toLowerCase() ?? "";
      const phone = order.customer_phone?.replace(/\D/g, "") ?? "";
      const key = email || phone || `${order.customer_name.trim().toLowerCase()}|${addressText(order.shipping_address).toLowerCase()}`;
      const current = unique.get(key);
      if (current) current.orderCount++;
      else unique.set(key, {
        name: order.customer_name,
        email: order.customer_email ?? "",
        phone: order.customer_phone ?? "",
        address: addressText(order.shipping_address),
        orderCount: 1,
        lastOrder: order.created_at,
      });
    }
    const customers = [...unique.values()];
    return (
      <section className="admin-panel rounded-xl border border-[#e7e4dc] bg-white p-4 shadow-sm sm:p-5">
        <form method="get" action="/admin" className="flex flex-wrap gap-3">
          <input type="hidden" name="view" value="customers" />
          <label className="relative min-w-[220px] flex-1"><span className="sr-only">Search customers</span><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" /><input name="q" defaultValue={search} placeholder="Search name, email, or phone…" className="admin-input pl-9" /></label>
          <button className="min-h-11 rounded-lg bg-[#282720] px-4 text-sm font-medium text-white">Search</button>
        </form>
        <p className="mt-5 border-t border-[#eeece6] pt-4 text-sm text-[#706e66]">{customers.length} unique customer contacts from the latest 1,000 orders</p>
        {customers.length === 0 ? <div className="mt-4"><EmptyState title="No customer details yet" detail="Customer contact details will be available here after orders are recorded." /></div> : (
          <>
            <div className="mt-3 hidden md:block">
              <table className="w-full table-fixed text-left text-sm">
                <thead className="border-b border-[#e9e6df] text-xs uppercase tracking-wide text-[#77746d]"><tr><th className="w-[34%] py-3 pr-4 font-medium">Customer</th><th className="w-[34%] py-3 pr-4 font-medium">Contact</th><th className="w-[12%] py-3 pr-4 font-medium">Orders</th><th className="w-[20%] py-3 font-medium">Last order</th></tr></thead>
                <tbody className="divide-y divide-[#eeece6]">{customers.map((customer) => <CustomerRow key={customer.email || customer.phone || customer.name} customer={customer} />)}</tbody>
              </table>
            </div>
            <div className="mt-3 space-y-3 md:hidden">{customers.map((customer) => <CustomerCard key={customer.email || customer.phone || customer.name} customer={customer} />)}</div>
          </>
        )}
      </section>
    );
  } catch (error) {
    return <DataError message={errorText(error)} />;
  }
}

function StatCard({ label, value, icon }: { label: string; value: React.ReactNode; icon: "products" | "active" | "orders" | "pending" }) {
  const icons = {
    products: <Package size={18} />,
    active: <CheckCircle2 size={18} />,
    orders: <ShoppingBag size={18} />,
    pending: <Clock3 size={18} />,
  };
  const hrefs = {
    products: "/admin?view=products",
    active: "/admin?view=products&status=active",
    orders: "/admin?view=orders",
    pending: "/admin?view=orders&status=pending",
  };
  return (
    <Link href={hrefs[icon]} className="admin-stat-card group flex min-h-28 rounded-xl border p-3 sm:p-4">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-start justify-between gap-2">
          <span className="min-w-0 break-words text-xs font-medium leading-4 text-[#77746d] xl:text-sm">{label}</span>
          <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f4f2ec] text-[#8b6a22] transition-colors group-hover:bg-[#d8b66a]/15 sm:h-10 sm:w-10">{icons[icon]}</span>
        </span>
        <span className="mt-2 text-2xl font-semibold tracking-tight text-[#282720] xl:text-3xl">{value}</span>
      </span>
    </Link>
  );
}

function QuickAction({ href, icon, label }: { href: string; icon: "plus" | "products" | "orders"; label: string }) {
  const primary = icon === "plus";
  return (
    <Link href={href} className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors ${primary ? "border-[#d8b66a] bg-[#d8b66a] text-[#101720] hover:bg-[#ead6a5]" : "border-[#34404e] bg-[#101720] text-[#f1f5f9] hover:border-[#d8b66a] hover:bg-[#1b2633]"}`}>
      {icon === "plus" ? <Plus size={16} /> : icon === "products" ? <Package size={16} /> : <ShoppingBag size={16} />}
      {label}
    </Link>
  );
}

function RecentProduct({ product }: { product: ProductRow }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <Thumbnail src={product.image} alt={product.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-[#34332e]">{product.name}</p>
        <p className="mt-1 text-xs text-[#77746d]">{money(product.price)} · {product.stock} in stock</p>
      </div>
      <StatusBadge active={product.active} />
    </div>
  );
}

function OrderList({ orders, items, overview = false }: { orders: OrderRow[]; items: OrderItemRow[]; overview?: boolean }) {
  return (
    <>
      <div className={`mt-3 hidden ${overview ? "xl:block" : "2xl:block"}`}>
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b border-[#273444] text-[10px] uppercase tracking-wide text-[#94A3B8]">
              <tr>
                <th className="w-[14%] px-2 py-3 text-left font-medium">Order ID</th>
                <th className="w-[11%] px-2 py-3 text-left font-medium">Customer</th>
                <th className="w-[14%] px-2 py-3 text-left font-medium">Contact</th>
                <th className="w-[12%] px-2 py-3 text-left font-medium">Date</th>
                <th className="w-[9%] px-2 py-3 text-left font-medium">Total</th>
                <th className="w-[34%] px-2 py-3 text-left font-medium">Status</th>
                <th className="w-[6%] px-1 py-3 text-center font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#273444]">
              {orders.map((order) => (
                <tr key={order.id}>
                  <td className="break-all px-2 py-3 text-xs font-medium text-[#f1f5f9]">{order.order_number || order.id.slice(0, 8)}</td>
                  <td className="break-words px-2 py-3 text-xs text-[#f1f5f9]">{order.customer_name}</td>
                  <td className="break-all px-2 py-3 text-xs text-[#94A3B8]">{order.customer_phone || order.customer_email || "—"}</td>
                  <td className="break-words px-2 py-3 text-xs text-[#94A3B8]">{dateText(order.created_at)}</td>
                  <td className="break-words px-2 py-3 text-xs font-medium text-[#f1f5f9]">{money(order.total)}</td>
                  <td className="px-2 py-3"><OrderStatusControl key={`${order.id}-${order.status}`} id={order.id} status={order.status} /></td>
                  <td className="px-1 py-3 text-center"><OrderDetails order={order} items={items} iconOnly /></td>
                </tr>
              ))}
            </tbody>
          </table>
      </div>
      <div className={`${overview ? "xl:hidden" : "2xl:hidden"} space-y-3`}>
        {orders.map((order) => <OrderCard key={order.id} order={order} items={items} />)}
      </div>
    </>
  );
}

function OrderCard({ order, items }: { order: OrderRow; items: OrderItemRow[] }) {
  return (
    <article className="admin-record-card rounded-lg border border-[#eeece6] p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className="break-all font-semibold text-[#34332e]">{order.order_number || order.id.slice(0, 8)}</p><p className="mt-1 break-words text-sm text-[#55534c]">{order.customer_name}</p><p className="mt-1 break-all text-xs text-[#77746d]">{[order.customer_phone, order.customer_email].filter(Boolean).join(" · ") || "No contact details"} · {dateText(order.created_at)}</p></div>
        <div className="text-right"><p className="font-semibold">{money(order.total)}</p><StatusText status={order.status} /></div>
      </div>
      <div className="mt-3"><OrderStatusControl key={`${order.id}-${order.status}`} id={order.id} status={order.status} /></div>
      <div className="mt-2"><OrderDetails order={order} items={items} /></div>
    </article>
  );
}

function OrderDetails({ order, items, iconOnly = false }: { order: OrderRow; items: OrderItemRow[]; iconOnly?: boolean }) {
  const address = addressText(order.shipping_address);
  const orderItems = items.filter((item) => item.order_id === order.id);
  return (
    <details className="text-sm">
      <summary aria-label={iconOnly ? `View details for order ${order.order_number || order.id.slice(0, 8)}` : undefined} className={`min-h-10 cursor-pointer py-2 font-medium text-[#755919] ${iconOnly ? "list-none" : ""}`}>
        {iconOnly ? <Eye size={16} aria-hidden="true" className="mx-auto" /> : "Order details"}
      </summary>
      <div className="space-y-2 break-words pb-2 text-xs text-[#59574f]">
        <p><strong className="font-medium text-[#34332e]">Payment:</strong> {(order.payment_method || "—").toUpperCase()} · {statusLabel(order.payment_status || "unpaid")}</p>
        <p><strong className="font-medium text-[#34332e]">Delivery address:</strong> {address || "Not provided"}</p>
        <p className="font-medium text-[#34332e]">Products:</p>
        {orderItems.length ? <ul className="list-inside list-disc space-y-1">{orderItems.map((item, index) => <li key={`${item.order_id}-${index}`}>{item.quantity} × {item.product_name} · {money(Number(item.unit_price))} each</li>)}</ul> : <p>Product details are not attached to this order.</p>}
      </div>
    </details>
  );
}

function StatusText({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending: "bg-amber-50 text-amber-800",
    confirmed: "bg-sky-50 text-sky-800",
    processing: "bg-indigo-50 text-indigo-800",
    shipped: "bg-violet-50 text-violet-800",
    delivered: "bg-emerald-50 text-emerald-800",
    cancelled: "bg-red-50 text-red-800",
    refunded: "bg-[#f0eee8] text-[#69675f]",
  };
  return <span className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${colors[status] ?? "bg-[#f0eee8] text-[#69675f]"}`}>{statusLabel(status)}</span>;
}

function CustomerRow({ customer }: { customer: CustomerRow }) {
  return <tr><td className="max-w-0 break-words py-3 pr-4 font-medium text-[#34332e]"><span className="block break-words">{customer.name}</span><span className="mt-1 block max-w-xs truncate text-xs font-normal text-[#77746d]">{customer.address || "No delivery address"}</span></td><td className="max-w-0 break-all py-3 pr-4 text-[#55534c]">{customer.phone || "—"}<span className="mt-1 block break-all text-xs text-[#77746d]">{customer.email}</span></td><td className="py-3 pr-4">{customer.orderCount}</td><td className="break-words py-3 text-[#55534c]">{dateText(customer.lastOrder)}</td></tr>;
}

function CustomerCard({ customer }: { customer: CustomerRow }) {
  return <article className="admin-record-card rounded-lg border border-[#eeece6] p-4"><h3 className="break-words font-medium text-[#34332e]">{customer.name}</h3><p className="mt-1 break-all text-sm text-[#55534c]">{customer.phone || "No phone"}{customer.email ? ` · ${customer.email}` : ""}</p><p className="mt-1 break-words text-xs text-[#77746d]">{customer.address || "No delivery address"}</p><div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-[#77746d]"><span>{customer.orderCount} orders</span><span>Last order {dateText(customer.lastOrder)}</span></div></article>;
}

function PageLink({ view, page, search, product, category, status, label }: { view: string; page: number; search?: string; product?: string; category?: string; status?: string; label: string }) {
  const params = new URLSearchParams({ view, page: String(page) });
  if (search) params.set("q", search);
  if (product) params.set("product", product);
  if (category) params.set("category", category);
  if (status) params.set("status", status);
  return <Link href={`/admin?${params}`} className="inline-flex min-h-11 items-center rounded-lg border border-[#d6d2c8] bg-white px-4 text-sm font-medium text-[#45433d] hover:bg-[#f4f2ec]">{label}</Link>;
}

function addressText(address: Record<string, unknown>) {
  return Object.values(address ?? {}).filter((value): value is string => typeof value === "string" && value.trim().length > 0).join(", ");
}

function dateText(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-BD", { year: "numeric", month: "short", day: "numeric" });
}

function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

async function getOrderItems(orders: OrderRow[]) {
  if (!orders.length) return [];
  const ids = orders.map((order) => order.id).join(",");
  return await adminRequest(`order_items?select=order_id,product_name,quantity,unit_price&order_id=in.(${ids})&order=created_at.asc`) as OrderItemRow[];
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p role="status" className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{children}</p>;
}

function DataError({ message }: { message: string }) {
  return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p className="font-medium">Could not load this section.</p><p className="mt-1 break-words">{message}</p><p className="mt-2 text-xs">Check the Supabase setup and try again.</p></div>;
}
