import { useEffect, useMemo, useState } from "react";

type CountdownTimerProps = {
  expiresAt: string;
  onExpire: () => void;
};

const getTimeLeft = (expiresAt: string) =>
  Math.max(0, new Date(expiresAt).getTime() - Date.now());

export function CountdownTimer({
  expiresAt,
  onExpire,
}: CountdownTimerProps) {
  const [remainingMs, setRemainingMs] = useState(() => getTimeLeft(expiresAt));

  useEffect(() => {
    setRemainingMs(getTimeLeft(expiresAt));

    const interval = window.setInterval(() => {
      const nextValue = getTimeLeft(expiresAt);
      setRemainingMs(nextValue);

      if (nextValue <= 0) {
        window.clearInterval(interval);
        onExpire();
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [expiresAt, onExpire]);

  const { minutes, seconds } = useMemo(() => {
    const totalSeconds = Math.ceil(remainingMs / 1000);

    return {
      minutes: Math.floor(totalSeconds / 60),
      seconds: totalSeconds % 60,
    };
  }, [remainingMs]);

  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
      Reservation expires in {minutes}:{seconds.toString().padStart(2, "0")}
    </div>
  );
}
