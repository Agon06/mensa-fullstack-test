import "dotenv/config";

import cron from "node-cron";

import { app } from "./app";
import { prisma } from "./prisma";
import { expireReservations } from "./services/reservationService";

const port = Number(process.env.PORT ?? 3001);

cron.schedule("*/30 * * * * *", async () => {
  try {
    const expiredCount = await expireReservations(prisma);
    if (expiredCount > 0) {
      console.log(`Expired ${expiredCount} reservation(s).`);
    }
  } catch (error) {
    console.error("Failed to expire reservations", error);
  }
});

app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});
