-- auto loan: the vehicle the customer wants to buy (new / used, make, model, year, power in hp)
ALTER TABLE "application" ADD COLUMN "vehicle" JSONB;
