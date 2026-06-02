import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { isAppError } from "./errors";
import { prisma } from "./prisma";
import {
  checkoutReservation,
  reserveProduct,
} from "./services/reservationService";

const reserveSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive().max(10).default(1),
  userId: z.string().min(1),
});

const checkoutSchema = z.object({
  reservationId: z.string().min(1),
  userId: z.string().min(1).optional(),
});

export const app = express();

app.use(cors());
app.use(express.json());
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/products", async (_req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      orderBy: { name: "asc" },
    });

    res.json(products);
  } catch (error) {
    next(error);
  }
});

app.post("/reserve", async (req, res, next) => {
  try {
    const payload = reserveSchema.parse(req.body);
    const reservation = await reserveProduct(payload);

    res.status(201).json({
      reservationId: reservation.id,
      productId: reservation.productId,
      status: reservation.status,
      expiresAt: reservation.expiresAt,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/checkout", async (req, res, next) => {
  try {
    const payload = checkoutSchema.parse(req.body);
    const order = await checkoutReservation(payload);

    res.status(201).json({
      orderId: order.id,
      reservationId: order.reservationId,
      createdAt: order.createdAt,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/metrics", async (_req, res, next) => {
  try {
    const [productCount, activeReservations, completedOrders] =
      await Promise.all([
        prisma.product.count(),
        prisma.reservation.count({ where: { status: "PENDING" } }),
        prisma.order.count(),
      ]);
    const stockAggregate = await prisma.product.aggregate({
      _sum: {
        stock: true,
      },
    });
    const productsOutOfStock = await prisma.product.count({
      where: { stock: 0 },
    });

    res.json({
      active_reservations: activeReservations,
      completed_orders: completedOrders,
      products_out_of_stock: productsOutOfStock,
      total_products: productCount,
      total_stock_remaining: stockAggregate._sum.stock ?? 0,
      uptime: process.uptime(),
    });
  } catch (error) {
    next(error);
  }
});

app.use(
  (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: "Invalid request payload.",
        issues: error.flatten(),
      });
      return;
    }

    if (isAppError(error)) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }

    console.error(error);
    res.status(500).json({ error: "Internal server error." });
  },
);
