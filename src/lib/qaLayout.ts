/** Where a new question/answer pair goes. Pure geometry, no Excalidraw. */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const QA_SIZE = {
  questionWidth: 280,
  answerWidth: 340,
  height: 120,
  /** Horizontal space between the boxes (the arrow runs here). */
  gap: 100,
  /** Vertical space between stacked pairs. */
  stackGap: 48,
};

export interface QaPlacement {
  question: Rect;
  answer: Rect;
}

/** A brand-new pair centred on a point (e.g. the middle of the screen). */
export function placeNewPair(center: { x: number; y: number }): QaPlacement {
  const { questionWidth, answerWidth, height, gap } = QA_SIZE;
  const total = questionWidth + gap + answerWidth;
  const x = center.x - total / 2;
  const y = center.y - height / 2;
  return {
    question: { x, y, width: questionWidth, height },
    answer: { x: x + questionWidth + gap, y, width: answerWidth, height },
  };
}

/** The next pair, stacked under an existing one and aligned with it. */
export function placePairBelow(existing: { question: Rect; answer?: Rect }): QaPlacement {
  const { questionWidth, answerWidth, height, gap, stackGap } = QA_SIZE;
  const bottom = Math.max(
    existing.question.y + existing.question.height,
    existing.answer ? existing.answer.y + existing.answer.height : -Infinity,
  );
  const x = existing.question.x;
  const y = bottom + stackGap;
  const answerX = existing.answer ? existing.answer.x : x + existing.question.width + gap;
  return {
    question: { x, y, width: Math.max(questionWidth, existing.question.width), height },
    answer: { x: answerX, y, width: existing.answer?.width ?? answerWidth, height },
  };
}

/** An answer box for something you already wrote: to its right, matching its height. */
export function placeAnswerFor(question: Rect): Rect {
  const { answerWidth, height, gap } = QA_SIZE;
  return {
    x: question.x + question.width + gap,
    y: question.y,
    width: answerWidth,
    height: Math.max(height, question.height),
  };
}

/** Arrow from the question's right edge to the answer's left edge, at the question's middle. */
export function arrowBetween(question: Rect, answer: Rect, inset = 8) {
  const startX = question.x + question.width + inset;
  const endX = answer.x - inset;
  const y = question.y + Math.min(question.height, answer.height) / 2;
  return { x: startX, y, width: Math.max(1, endX - startX) };
}
