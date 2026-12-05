import React, { useEffect, useState } from "react";
import { Text } from "ink";

export type PetMood =
  | "idle"
  | "thinking"
  | "writing"
  | "tool"
  | "error"
  | "plan"
  | "question";

const FACES: Record<PetMood, string> = {
  idle: "(=^･ω･^=)",
  thinking: "(=^･_･^=)",
  writing: "(=^•_•^=)",
  tool: "(=^o_o^=)",
  error: "(=^x_x^=)",
  plan: "(=^¬_¬^=)",
  question: "(=^o_o^=)",
};

/**
 * A tiny terminal cat that walks across the chat. It reflects the agent state
 * through its face and moves one column every few frames.
 */
export function Pet({ mood, columns }: { mood: PetMood; columns: number }) {
  const [x, setX] = useState(1);
  const [step, setStep] = useState(0);
  const maxX = Math.max(1, columns - 13);

  useEffect(() => {
    const timer = setInterval(() => {
      setX((value) => (value >= maxX ? 1 : value + 1));
      setStep((value) => (value === 0 ? 1 : 0));
    }, 450);
    return () => clearInterval(timer);
  }, [maxX]);

  const face = FACES[mood];
  return (
    <Text>
      {" ".repeat(Math.min(x, maxX))}
      {face}
      {step === 0 ? "  " : " ~"}
    </Text>
  );
}
