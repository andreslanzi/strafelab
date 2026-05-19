-- AlterTable: add payer identification fields to BankTransfer
ALTER TABLE "BankTransfer"
  ADD COLUMN "payerCbu"  TEXT,
  ADD COLUMN "payerName" TEXT;
