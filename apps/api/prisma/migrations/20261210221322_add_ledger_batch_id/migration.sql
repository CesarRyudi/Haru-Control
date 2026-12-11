-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN     "batch_id" TEXT;

-- CreateIndex
CREATE INDEX "ledger_entries_batch_id_idx" ON "ledger_entries"("batch_id");
