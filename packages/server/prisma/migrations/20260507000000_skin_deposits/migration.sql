-- AlterEnum
ALTER TYPE "CoinTxType" ADD VALUE 'SKIN_DEPOSIT';

-- CreateEnum
CREATE TYPE "SkinDepositStatus" AS ENUM ('QUOTED', 'AWAITING_ACCEPT', 'HELD', 'RELEASED', 'REVOKED', 'REJECTED', 'EXPIRED', 'CANCELLED');

-- AlterTable
ALTER TABLE "CoinTransaction" ADD COLUMN "skinDepositId" TEXT;

-- CreateTable
CREATE TABLE "SkinDeposit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SkinDepositStatus" NOT NULL DEFAULT 'QUOTED',
    "totalValueUSD" DOUBLE PRECISION NOT NULL,
    "totalValueARS" INTEGER NOT NULL,
    "totalCoinsOffer" INTEGER NOT NULL,
    "exchangeRate" DOUBLE PRECISION NOT NULL,
    "adminNotes" TEXT,
    "rejectionReason" TEXT,
    "quotedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userSentTradeAt" TIMESTAMP(3),
    "tradeAcceptedAt" TIMESTAMP(3),
    "releaseAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "tradeOfferId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SkinDeposit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkinDepositItem" (
    "id" TEXT NOT NULL,
    "depositId" TEXT NOT NULL,
    "marketHashName" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "iconUrl" TEXT NOT NULL,
    "steamMarketUSD" DOUBLE PRECISION NOT NULL,
    "tier" TEXT NOT NULL,
    "marginPct" INTEGER NOT NULL,
    "coinsOffer" INTEGER NOT NULL,

    CONSTRAINT "SkinDepositItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkinInventory" (
    "id" TEXT NOT NULL,
    "skinDepositId" TEXT,
    "marketHashName" TEXT NOT NULL,
    "assetId" TEXT,
    "costBasisCoins" INTEGER NOT NULL,
    "costBasisARS" INTEGER NOT NULL,
    "steamMarketUSDAtAcquisition" DOUBLE PRECISION NOT NULL,
    "acquiredFromUserId" TEXT NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liquidated" BOOLEAN NOT NULL DEFAULT false,
    "liquidationPlatform" TEXT,
    "liquidationUSD" DOUBLE PRECISION,
    "liquidatedAt" TIMESTAMP(3),

    CONSTRAINT "SkinInventory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SkinDeposit_status_idx" ON "SkinDeposit"("status");
CREATE INDEX "SkinDeposit_userId_idx" ON "SkinDeposit"("userId");
CREATE INDEX "SkinDeposit_releaseAt_idx" ON "SkinDeposit"("releaseAt");
CREATE INDEX "SkinInventory_liquidated_idx" ON "SkinInventory"("liquidated");
CREATE INDEX "SkinInventory_skinDepositId_idx" ON "SkinInventory"("skinDepositId");

-- AddForeignKey
ALTER TABLE "CoinTransaction" ADD CONSTRAINT "CoinTransaction_skinDepositId_fkey" FOREIGN KEY ("skinDepositId") REFERENCES "SkinDeposit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SkinDeposit" ADD CONSTRAINT "SkinDeposit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SkinDepositItem" ADD CONSTRAINT "SkinDepositItem_depositId_fkey" FOREIGN KEY ("depositId") REFERENCES "SkinDeposit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SkinInventory" ADD CONSTRAINT "SkinInventory_acquiredFromUserId_fkey" FOREIGN KEY ("acquiredFromUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SkinInventory" ADD CONSTRAINT "SkinInventory_skinDepositId_fkey" FOREIGN KEY ("skinDepositId") REFERENCES "SkinDeposit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
