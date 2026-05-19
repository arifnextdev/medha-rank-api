-- Drop legacy stripeOnboardingComplete column (no longer in User model)
ALTER TABLE "users" DROP COLUMN IF EXISTS "stripeOnboardingComplete";
