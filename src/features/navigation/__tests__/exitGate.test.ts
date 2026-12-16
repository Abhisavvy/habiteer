import { describe, it, expect } from "vitest";
import { exitGate } from "../exitGate";

describe("exitGate — one action per opening of a pop-up", () => {
  it("lets the first press through and blocks a second one during the exit", () => {
    const gate = exitGate();
    expect(gate.pass()).toBe(true);
    expect(gate.pass()).toBe(false);
    expect(gate.pass()).toBe(false);
  });

  it("opens again when the pop-up opens again", () => {
    const gate = exitGate();
    gate.pass();
    gate.reset();
    expect(gate.pass()).toBe(true);
  });
});
