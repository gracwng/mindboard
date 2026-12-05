import { describe, expect, it } from "vitest";
import { QA_SIZE, arrowBetween, placeAnswerFor, placeNewPair, placePairBelow } from "./qaLayout";

describe("Q&A layout", () => {
  it("centres a new pair, question left and answer right", () => {
    const { question, answer } = placeNewPair({ x: 0, y: 0 });
    expect(question.y).toBe(answer.y);
    expect(answer.x).toBe(question.x + question.width + QA_SIZE.gap);
    const left = question.x;
    const right = answer.x + answer.width;
    expect((left + right) / 2).toBeCloseTo(0);
    expect(question.y + question.height / 2).toBeCloseTo(0);
  });

  it("stacks the next pair under the taller box, keeping columns aligned", () => {
    const question = { x: 100, y: 100, width: 300, height: 120 };
    const answer = { x: 500, y: 100, width: 340, height: 220 }; // a long answer
    const next = placePairBelow({ question, answer });
    expect(next.question.x).toBe(100);
    expect(next.answer.x).toBe(500);
    expect(next.question.y).toBe(100 + 220 + QA_SIZE.stackGap);
    expect(next.question.width).toBe(300);
  });

  it("puts an answer to the right of existing text, at least as tall", () => {
    expect(placeAnswerFor({ x: 0, y: 50, width: 200, height: 40 })).toEqual({
      x: 200 + QA_SIZE.gap,
      y: 50,
      width: QA_SIZE.answerWidth,
      height: QA_SIZE.height,
    });
    expect(placeAnswerFor({ x: 0, y: 0, width: 200, height: 300 }).height).toBe(300);
  });

  it("runs the arrow between the facing edges", () => {
    const arrow = arrowBetween({ x: 0, y: 0, width: 100, height: 100 }, { x: 200, y: 0, width: 100, height: 100 });
    expect(arrow).toEqual({ x: 108, y: 50, width: 84 });
  });
});
