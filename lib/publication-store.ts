import type { PublicationReceipt, PublicationStore } from "./publication-types";

export function publicationStore(db: D1Database): PublicationStore {
  return {
    async claim(receipt) {
      const result = await db.prepare(
        "INSERT INTO publication_receipts (key,username,fingerprint,status,baseline,created,sent,item,destination,error) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING",
      ).bind(receipt.key, receipt.username, receipt.fingerprint, receipt.status, receipt.baseline,
        receipt.created, receipt.sent, receipt.item, receipt.destination, receipt.error).run();
      const current = await db.prepare("SELECT * FROM publication_receipts WHERE key=?")
        .bind(receipt.key).first<PublicationReceipt>();
      if (!current) throw new Error("Publication status could not be saved. Your draft is preserved.");
      return { created: result.meta.changes === 1, receipt: current };
    },
    async update(key, owner, patch) {
      const names = ["status", "baseline", "sent", "item", "destination", "error"] as const;
      const entries = names.filter(name => patch[name] !== undefined);
      if (!entries.length) return;
      await db.prepare(`UPDATE publication_receipts SET ${entries.map(name => `${name}=?`).join(",")} WHERE key=? AND username=? AND status NOT IN ('confirmed','existing','not_sent')`)
        .bind(...entries.map(name => patch[name]!), key, owner).run();
    },
  };
}
