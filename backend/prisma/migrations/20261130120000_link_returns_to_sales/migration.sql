-- One return per (item, sale) pair; NULL saleIds remain allowed for legacy rows
CREATE UNIQUE INDEX "ReturnRecord_itemId_saleId_key" ON "ReturnRecord"("itemId", "saleId");
