import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { app } from "../src/app";
import { prisma } from "../src/prisma";
import { expireReservations, reserveProduct } from "../src/services/reservationService";

describe("reservation flow", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.order.deleteMany();
    await prisma.inventoryLog.deleteMany();
    await prisma.reservation.deleteMany();
    await prisma.product.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("expires a reservation after five minutes and restores stock", async () => {
    const product = await prisma.product.create({
      data: {
        name: "Rare Hoodie",
        stock: 1,
      },
    });

    const reservation = await reserveProduct({
      productId: product.id,
      quantity: 1,
      userId: "timer-user",
    });

    await prisma.reservation.update({
      where: { id: reservation.id },
      data: {
        expiresAt: new Date(Date.now() - 1_000),
      },
    });

    const expiredCount = await expireReservations(prisma, new Date());
    const updatedReservation = await prisma.reservation.findUnique({
      where: { id: reservation.id },
    });
    const updatedProduct = await prisma.product.findUnique({
      where: { id: product.id },
    });

    expect(expiredCount).toBe(1);
    expect(updatedReservation?.status).toBe("EXPIRED");
    expect(updatedProduct?.stock).toBe(1);
  });

  it("allows only one successful reservation when 10 requests race for 1 item", async () => {
    const product = await prisma.product.create({
      data: {
        name: "Single Pair Sneakers",
        stock: 1,
      },
    });

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        request(app).post("/reserve").send({
          productId: product.id,
          quantity: 1,
          userId: `user-${index + 1}`,
        }),
      ),
    );

    const successCount = responses.filter((response) => response.status === 201).length;
    const failureCount = responses.filter((response) => response.status === 409).length;
    const finalProduct = await prisma.product.findUnique({
      where: { id: product.id },
    });

    expect(successCount).toBe(1);
    expect(failureCount).toBe(9);
    expect(finalProduct?.stock).toBe(0);
  }, 15_000);

  it("prevents duplicate active reservations for the same user and product", async () => {
    const product = await prisma.product.create({
      data: {
        name: "Limited Cap",
        stock: 3,
      },
    });

    const responses = await Promise.all(
      Array.from({ length: 2 }, () =>
        request(app).post("/reserve").send({
          productId: product.id,
          quantity: 1,
          userId: "same-user",
        }),
      ),
    );

    const successCount = responses.filter((response) => response.status === 201).length;
    const failureCount = responses.filter((response) => response.status === 409).length;
    const reservations = await prisma.reservation.findMany({
      where: {
        productId: product.id,
        userId: "same-user",
        status: "PENDING",
      },
    });

    expect(successCount).toBe(1);
    expect(failureCount).toBe(1);
    expect(reservations).toHaveLength(1);
  });
});
