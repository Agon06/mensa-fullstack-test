import axios from "axios";
import { useState } from "react";

import { CountdownTimer } from "./CountdownTimer";
import { useInventory } from "./useInventory";

type ReservationState = {
  expiresAt: string;
  productId: string;
  reservationId: string;
};

type CheckoutState = "idle" | "loading" | "success";

const api = axios.create({
  baseURL: "http://localhost:3001",
  timeout: 10000,
});

const demoUserId = "drop-user-123";

export default function App() {
  const { products, loading, error: inventoryError, refetch } = useInventory();
  const [activeReservation, setActiveReservation] = useState<ReservationState | null>(null);
  const [reservingProductId, setReservingProductId] = useState<string | null>(null);
  const [checkoutState, setCheckoutState] = useState<CheckoutState>("idle");
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleReserve = async (productId: string) => {
    if (activeReservation || reservingProductId) {
      return;
    }

    setFeedback(null);
    setReservingProductId(productId);

    try {
      const response = await api.post<ReservationState>("/reserve", {
        productId,
        quantity: 1,
        userId: demoUserId,
      });

      setActiveReservation(response.data);
      setFeedback("Reservation confirmed. Complete checkout before the timer ends.");
      await refetch();
    } catch (error) {
      if (axios.isAxiosError(error)) {
        setFeedback(
          error.response?.data?.error ??
            "Reservation failed because the stock changed before your click completed.",
        );
      } else {
        setFeedback("Network error while reserving the product.");
      }
    } finally {
      setReservingProductId(null);
    }
  };

  const handleCheckout = async () => {
    if (!activeReservation) {
      return;
    }

    setCheckoutState("loading");
    setFeedback(null);

    try {
      await api.post("/checkout", {
        reservationId: activeReservation.reservationId,
        userId: demoUserId,
      });

      setCheckoutState("success");
      setFeedback("Checkout completed successfully.");
      setActiveReservation(null);
      await refetch();
    } catch (error) {
      if (axios.isAxiosError(error)) {
        setFeedback(error.response?.data?.error ?? "Checkout request failed.");
      } else {
        setFeedback("Network error while completing checkout.");
      }
    } finally {
      setCheckoutState("idle");
    }
  };

  const handleReservationExpired = async () => {
    setActiveReservation(null);
    setFeedback("Your reservation expired after 5 minutes.");
    await refetch();
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-stone-950 px-6 py-16 text-stone-50">
        <div className="mx-auto max-w-5xl animate-pulse rounded-3xl border border-stone-800 bg-stone-900/70 p-8">
          Loading the product drop...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#292524,_#0c0a09_55%)] px-6 py-16 text-stone-50">
      <section className="mx-auto max-w-5xl">
        <div className="mb-10 flex flex-col gap-4 rounded-[32px] border border-white/10 bg-white/5 p-8 shadow-2xl backdrop-blur">
          <p className="text-sm uppercase tracking-[0.4em] text-amber-300">Limited Product Drop</p>
          <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
            Real-time reservations with race-condition protection
          </h1>
          <p className="max-w-2xl text-sm text-stone-300 sm:text-base">
            Stock refreshes every 5 seconds. Only one active reservation is allowed at a time,
            reserve buttons disable at zero stock, and failed reserve attempts surface clear errors.
          </p>
          {inventoryError ? (
            <div className="rounded-2xl border border-rose-400/40 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
              {inventoryError}
            </div>
          ) : null}
          {feedback ? (
            <div className="rounded-2xl border border-sky-400/40 bg-sky-400/10 px-4 py-3 text-sm text-sky-100">
              {feedback}
            </div>
          ) : null}
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {products.map((product) => {
            const isReservedCard = activeReservation?.productId === product.id;
            const isReserving = reservingProductId === product.id;
            const isSoldOut = product.stock === 0;
            const reserveDisabled =
              isSoldOut || isReserving || Boolean(activeReservation && !isReservedCard);

            return (
              <article
                key={product.id}
                className="rounded-[28px] border border-white/10 bg-stone-900/80 p-6 shadow-xl shadow-stone-950/30"
              >
                <div className="mb-6 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs uppercase tracking-[0.3em] text-stone-400">Drop item</p>
                    <h2 className="mt-2 text-2xl font-bold">{product.name}</h2>
                  </div>
                  <div
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      isSoldOut
                        ? "bg-rose-500/15 text-rose-200"
                        : "bg-emerald-500/15 text-emerald-200"
                    }`}
                  >
                    Stock: {product.stock}
                  </div>
                </div>

                {isReservedCard && activeReservation ? (
                  <div className="space-y-4">
                    <CountdownTimer
                      expiresAt={activeReservation.expiresAt}
                      onExpire={() => {
                        void handleReservationExpired();
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void handleCheckout();
                      }}
                      disabled={checkoutState === "loading"}
                      className="w-full rounded-2xl bg-emerald-400 px-4 py-3 font-semibold text-stone-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-stone-500"
                    >
                      {checkoutState === "loading" ? "Completing checkout..." : "Complete Checkout"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void handleReserve(product.id);
                    }}
                    disabled={reserveDisabled}
                    className="w-full rounded-2xl bg-amber-300 px-4 py-3 font-semibold text-stone-950 transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:bg-stone-600 disabled:text-stone-300"
                  >
                    {isReserving ? "Reserving..." : isSoldOut ? "Sold Out" : "Reserve"}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
