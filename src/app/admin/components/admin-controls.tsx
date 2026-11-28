"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, ShoppingBag, Trash2 } from "lucide-react";
import { deleteCategoryAction, saveCategoryAction, updateOrderAction } from "../actions/data";

type Category = { id: string; name: string; short_name: string; slug: string; subtitle: string; image: string; active: boolean; sort_order: number };
type Action = (data: FormData) => Promise<void | { warning?: string }>;

export function CategoryEditor({ categories }: { categories: Category[] }) {
  return (
    <div className="space-y-4">
      <div className="admin-panel rounded-xl border border-[#e7e4dc] bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-[#24231f]">Add a category</h2>
        <p className="mt-1 text-sm text-[#747169]">Create a collection for your products.</p>
        <CategoryForm />
      </div>
      {categories.length === 0 ? (
        <EmptyState title="No categories yet" detail="Add a category before creating products." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {categories.map((category) => <CategoryCard key={category.id} category={category} />)}
        </div>
      )}
    </div>
  );
}

function CategoryCard({ category }: { category: Category }) {
  return (
    <details className="admin-panel group rounded-xl border border-[#e7e4dc] bg-white p-4 shadow-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate font-medium text-[#282720]">{category.name}</span>
          <span className="mt-0.5 block text-xs text-[#77746d]">/{category.slug} · {category.active ? "Visible" : "Hidden"}</span>
        </span>
        <span className="rounded-lg border border-[#e7e4dc] px-3 py-2 text-xs font-medium text-[#59574f] group-open:bg-[#f4f2ec]">Edit</span>
      </summary>
      <div className="mt-4 border-t border-[#eeece6] pt-4">
        <CategoryForm category={category} />
        <div className="mt-4">
          <ConfirmActionButton
            id={category.id}
            action={deleteCategoryAction}
            label="Delete category"
            confirmMessage={`Delete "${category.name}"? Categories used by products cannot be deleted.`}
          />
        </div>
      </div>
    </details>
  );
}

function CategoryForm({ category }: { category?: Category }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [formKey, setFormKey] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    try {
      await saveCategoryAction(new FormData(event.currentTarget));
      setMessage("Category saved.");
      setFormKey((key) => key + 1);
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The category could not be saved.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form key={formKey} onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
      {category && <input type="hidden" name="id" value={category.id} />}
      <Field label="Category name" name="name" required defaultValue={category?.name} />
      <Field label="Short name" name="short_name" required defaultValue={category?.short_name} />
      <Field label="URL slug" name="slug" required defaultValue={category?.slug} />
      <Field label="Sort order" name="sort_order" type="number" defaultValue={category?.sort_order ?? 0} />
      <Field label="Image URL (HTTPS)" name="image" type="url" defaultValue={category?.image} />
      <Field label="Subtitle" name="subtitle" defaultValue={category?.subtitle} />
      <label className="flex min-h-11 items-center gap-2 text-sm text-[#45433d] sm:col-span-2">
        <input name="active" type="checkbox" defaultChecked={category?.active ?? true} className="h-4 w-4 accent-[#9c7929]" />
        Show this category in the storefront
      </label>
      {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      {message && <p role="status" className="text-sm text-emerald-700 sm:col-span-2">{message}</p>}
      <button disabled={pending} className="min-h-11 rounded-lg bg-[#282720] px-4 text-sm font-medium text-white hover:bg-[#3a382e] disabled:opacity-50 sm:col-span-2">
        {pending ? "Saving…" : category ? "Save category" : "Add category"}
      </button>
    </form>
  );
}

export function OrderStatusControl({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [selectedStatus, setSelectedStatus] = useState(status);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    try {
      await updateOrderAction(new FormData(event.currentTarget));
      setMessage("Status saved");
      router.refresh();
    } catch (updateError) {
      setSelectedStatus(status);
      setError(updateError instanceof Error ? updateError.message : "Order status could not be updated.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="admin-order-status flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`order-status-${id}`}>Order status</label>
      <select id={`order-status-${id}`} name="status" value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)} className="admin-input min-h-11 w-auto min-w-32 py-2">
        <option value="pending">Pending</option>
        <option value="confirmed">Confirmed</option>
        <option value="processing">Processing</option>
        <option value="shipped">Shipped</option>
        <option value="delivered">Delivered</option>
        <option value="cancelled">Cancelled</option>
        <option value="refunded">Refunded</option>
      </select>
      <button disabled={pending} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#d6d2c8] bg-white px-2.5 text-sm font-medium text-[#34332e] hover:bg-[#f4f2ec] disabled:opacity-50">
        {pending ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />}
        {pending ? "Saving…" : "Update"}
      </button>
      {message && <span role="status" className="text-xs text-emerald-700">{message}</span>}
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </form>
  );
}

export function ConfirmActionButton({ id, action, label, confirmMessage, onComplete }: { id: string; action: Action; label: string; confirmMessage: string; onComplete?: (result: Awaited<ReturnType<Action>>) => void | Promise<void> }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run() {
    setPending(true);
    setError("");
    setMessage("");
    try {
      const data = new FormData();
      data.set("id", id);
      const result = await action(data);
      setMessage(result?.warning || "Done.");
      if (onComplete) await onComplete(result);
      else router.refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "The action could not be completed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={() => setConfirming(true)} disabled={pending} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-red-300 hover:bg-red-950/40 disabled:opacity-50">
        {pending ? <LoaderCircle size={16} className="animate-spin" /> : <Trash2 size={16} />}
        {pending ? "Working…" : label}
      </button>
      {message && <p role="status" className="mt-1 text-xs text-emerald-700">{message}</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      {confirming && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby={`confirm-title-${id}`} className="w-full max-w-sm rounded-xl border border-[#273444] bg-[#151E29] p-5 shadow-2xl">
            <h2 id={`confirm-title-${id}`} className="font-semibold text-[#F1F5F9]">Delete this item?</h2>
            <p className="mt-2 text-sm leading-6 text-[#94A3B8]">{confirmMessage}</p>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => setConfirming(false)} className="min-h-11 rounded-lg border border-[#273444] bg-[#1B2633] px-4 text-sm font-medium text-[#F1F5F9] hover:bg-[#263445]">Cancel</button>
              <button type="button" disabled={pending} onClick={() => { setConfirming(false); void run(); }} className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50">Delete</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function Field({ label, name, type = "text", required = false, defaultValue }: { label: string; name: string; type?: string; required?: boolean; defaultValue?: string | number }) {
  return (
    <label className="block text-sm font-medium text-[#45433d]">
      {label}
      <input name={name} type={type} required={required} min={type === "number" ? 0 : undefined} step={name === "sort_order" ? 1 : undefined} defaultValue={defaultValue} className="admin-input mt-1.5" />
    </label>
  );
}

export function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[#d8d5cc] bg-white px-6 py-12 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f4f2ec] text-[#77746d]"><ShoppingBag size={20} /></div>
      <h3 className="mt-4 font-semibold text-[#282720]">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-[#747169]">{detail}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
