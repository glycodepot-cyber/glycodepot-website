import type { Vendor } from "@/lib/vendors/store";

const input = "mt-1 h-11 w-full rounded-lg border px-3 font-normal";

/** Shared vendor profile fields for the create and edit forms. */
export function VendorFields({ vendor }: { vendor?: Vendor | null }) {
  const v = vendor;
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">
          Company name
          <input required name="name" defaultValue={v?.name ?? ""} className={input} />
        </label>
        <label className="text-sm font-semibold">
          Legal name
          <input name="legalName" defaultValue={v?.legal_name ?? ""} placeholder="Used as the supplier label" className={input} />
        </label>
        <label className="text-sm font-semibold">
          Vendor code <span className="font-normal text-[var(--color-muted)]">(optional, e.g. A31)</span>
          <input name="code" defaultValue={v?.code ?? ""} placeholder="A31" className={input} />
        </label>
        <label className="text-sm font-semibold">
          Contact name
          <input name="contactName" defaultValue={v?.contact_name ?? ""} className={input} />
        </label>
        <label className="text-sm font-semibold">
          Purchasing email <span className="font-normal text-[var(--color-muted)]">(draft &ldquo;To&rdquo;)</span>
          <input type="email" name="contactEmail" defaultValue={v?.contact_email ?? ""} className={input} />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">
          CC emails <span className="font-normal text-[var(--color-muted)]">(optional, comma-separated)</span>
          <input name="ccEmails" defaultValue={v?.cc_emails ?? ""} className={input} />
        </label>
        <label className="text-sm font-semibold">
          Phone
          <input name="phone" defaultValue={v?.phone ?? ""} className={input} />
        </label>
        <label className="text-sm font-semibold">
          Website <span className="font-normal text-[var(--color-muted)]">(optional)</span>
          <input
            name="website"
            defaultValue={v?.website ?? ""}
            placeholder="https://"
            className={input}
          />
        </label>
        <label className="text-sm font-semibold">
          Country
          <input name="country" defaultValue={v?.country ?? ""} className={input} />
        </label>
        <label className="text-sm font-semibold">
          Status
          <select name="status" defaultValue={v?.status ?? "active"} className={input}>
            <option value="active">Active</option>
            <option value="paused">Paused (no vendor drafts)</option>
          </select>
        </label>
      </div>
      <label className="text-sm font-semibold">
        Internal notes
        <textarea name="notes" rows={3} defaultValue={v?.notes ?? ""} className="mt-1 w-full rounded-lg border p-3 font-normal" />
      </label>
    </div>
  );
}
