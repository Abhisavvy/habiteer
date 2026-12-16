import { useEffect, useRef, useState } from "react";
import { Pressable, Text, Vibration } from "react-native";
import { r } from "./styles";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Tap to start a countdown for a step; tap again to stop. Vibrates when it ends. */
export function StepTimer({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const toggle = () => {
    if (timer.current) {
      stop();
      setLeft(null);
      return;
    }
    setLeft(seconds);
    timer.current = setInterval(() => {
      setLeft((s) => {
        if (s === null) return null;
        if (s <= 1) {
          stop();
          Vibration.vibrate([0, 400, 200, 400]);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  };

  const label = left === null ? `⏱ ${fmt(seconds)}` : left === 0 ? "✓ Done" : `⏸ ${fmt(left)}`;
  return (
    <Pressable style={[r.chip, left !== null && left > 0 && r.chipOn]} onPress={toggle} aria-label={`Timer ${fmt(seconds)}`}>
      <Text style={r.mono}>{label}</Text>
    </Pressable>
  );
}
