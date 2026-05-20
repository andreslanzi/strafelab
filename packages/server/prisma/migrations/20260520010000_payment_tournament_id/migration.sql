-- AlterTable: link MercadoPago payments to a tournament for auto-registration on approval
ALTER TABLE "Payment"
  ADD COLUMN "tournamentId" TEXT REFERENCES "Tournament"("id");
