-- AlterTable
ALTER TABLE "UserShopAccess" ADD COLUMN     "createdByUserId" TEXT;

-- AddForeignKey
ALTER TABLE "UserShopAccess" ADD CONSTRAINT "UserShopAccess_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
