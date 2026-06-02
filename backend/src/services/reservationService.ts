import { Prisma } from "@prisma/client";
import type { PrismaClient, Reservation } from "@prisma/client";

import { RESERVATION_WINDOW_MS } from "../constants";
import { AppError } from "../errors";
import { prisma } from "../prisma";

type PrismaTransaction = Prisma.TransactionClient;

export type ReserveProductInput = {
  productId: string;
  quantity: number;
  userId: string;
};

export type CheckoutReservationInput = {
  reservationId: string;
  userId?: string | undefined;
};

const restoreReservationStock = async (
  tx: PrismaTransaction,
  reservation: Reservation,
  reason: string,
) => {
  await tx.product.update({
    where: { id: reservation.productId },
    data: { stock: { increment: reservation.quantity } },
  });

  await tx.inventoryLog.create({
    data: {
      productId: reservation.productId,
      reservationId: reservation.id,
      userId: reservation.userId,
      change: reservation.quantity,
      reason,
    },
  });
};

export const reserveProduct = async (
  input: ReserveProductInput,
  prismaClient: PrismaClient = prisma,
) => {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + RESERVATION_WINDOW_MS);
  const activeReservationKey = `${input.userId}:${input.productId}`;

  try {
    return await prismaClient.$transaction(
      async (tx) => {
        const stockUpdate = await tx.product.updateMany({
          where: {
            id: input.productId,
            stock: { gte: input.quantity },
          },
          data: {
            stock: { decrement: input.quantity },
          },
        });

        if (stockUpdate.count === 0) {
          throw new AppError(
            409,
            "Reservation failed because the item is already out of stock.",
          );
        }

        const reservation = await tx.reservation.create({
          data: {
            productId: input.productId,
            quantity: input.quantity,
            userId: input.userId,
            activeReservationKey,
            status: "PENDING",
            expiresAt,
          },
        });

        await tx.inventoryLog.create({
          data: {
            productId: input.productId,
            reservationId: reservation.id,
            userId: input.userId,
            change: -input.quantity,
            reason: "RESERVED",
          },
        });

        return reservation;
      },
      {
        maxWait: 1_000,
        timeout: 3_000,
      },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P1008" || error.code === "P2028" || error.code === "P2034")
    ) {
      throw new AppError(
        409,
        "Reservation failed because another request claimed the remaining stock first.",
      );
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new AppError(
        409,
        "You already have an active reservation for this product.",
      );
    }

    throw error;
  }
};

export const checkoutReservation = async (
  input: CheckoutReservationInput,
  prismaClient: PrismaClient = prisma,
) => {
  const now = new Date();

  return prismaClient.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: input.reservationId },
    });

    if (!reservation) {
      throw new AppError(404, "Reservation not found.");
    }

    if (input.userId && reservation.userId !== input.userId) {
      throw new AppError(403, "This reservation belongs to another user.");
    }

    if (reservation.status === "COMPLETED") {
      throw new AppError(409, "Reservation has already been checked out.");
    }

    if (reservation.status === "EXPIRED" || reservation.expiresAt <= now) {
      if (reservation.status === "PENDING") {
        await tx.reservation.update({
          where: { id: reservation.id },
          data: {
            activeReservationKey: null,
            status: "EXPIRED",
          },
        });

        await restoreReservationStock(
          tx,
          reservation,
          "EXPIRED_DURING_CHECKOUT",
        );
      }

      throw new AppError(409, "Reservation has expired.");
    }

    const order = await tx.order.create({
      data: { reservationId: reservation.id },
    });

    await tx.reservation.update({
      where: { id: reservation.id },
      data: {
        activeReservationKey: null,
        status: "COMPLETED",
      },
    });

    await tx.inventoryLog.create({
      data: {
        productId: reservation.productId,
        reservationId: reservation.id,
        userId: reservation.userId,
        change: 0,
        reason: "CHECKOUT_COMPLETED",
      },
    });

    return order;
  });
};

export const expireReservations = async (
  prismaClient: PrismaClient = prisma,
  now = new Date(),
) => {
  return prismaClient.$transaction(async (tx) => {
    const expiredReservations = await tx.reservation.findMany({
      where: {
        status: "PENDING",
        expiresAt: { lte: now },
      },
    });

    for (const reservation of expiredReservations) {
      await tx.reservation.update({
        where: { id: reservation.id },
        data: {
          activeReservationKey: null,
          status: "EXPIRED",
        },
      });

      await restoreReservationStock(tx, reservation, "EXPIRED");
    }

    return expiredReservations.length;
  });
};
