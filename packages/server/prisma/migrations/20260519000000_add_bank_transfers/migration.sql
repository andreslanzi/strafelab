-- CreateEnum
CREATE TYPE "BankTransferStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BankTransferPurpose" AS ENUM ('COINS', 'TOURNAMENT_ENTRY');

-- CreateTable
CREATE TABLE "BankTransfer" (
    "id"           TEXT NOT NULL,
    "userId"       TEXT NOT NULL,
    "amountARS"    INTEGER NOT NULL,
    "coinsAwarded" INTEGER NOT NULL,
    "reference"    TEXT NOT NULL,
    "purpose"      "BankTransferPurpose" NOT NULL DEFAULT 'COINS',
    "tournamentId" TEXT,
    "status"       "BankTransferStatus" NOT NULL DEFAULT 'PENDING',
    "adminNotes"   TEXT,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt"  TIMESTAMP(3),

    CONSTRAINT "BankTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankTransfer_reference_key" ON "BankTransfer"("reference");

-- CreateIndex
CREATE INDEX "BankTransfer_status_idx" ON "BankTransfer"("status");

-- CreateIndex
CREATE INDEX "BankTransfer_userId_idx" ON "BankTransfer"("userId");

-- AddForeignKey
ALTER TABLE "BankTransfer" ADD CONSTRAINT "BankTransfer_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransfer" ADD CONSTRAINT "BankTransfer_tournamentId_fkey"
    FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE SET NULL ON UPDATE CASCADE;
