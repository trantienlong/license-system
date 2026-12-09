-- Story 1.10: người được tính doanh số của đơn (architecture mục 5, 6.4 bước 8, mục 10).
-- AlterTable
ALTER TABLE "Order" ADD COLUMN "creditedToId" UUID;

-- CreateIndex
CREATE INDEX "Order_creditedToId_paidAt_idx" ON "Order"("creditedToId", "paidAt");
