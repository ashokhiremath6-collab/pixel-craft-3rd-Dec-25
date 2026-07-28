ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "payment_method" text NOT NULL DEFAULT 'bank_transfer';
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "gpay_number" text;
