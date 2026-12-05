/**
 * Q&A cards: a question box and an answer box joined by an arrow, built from
 * ordinary Excalidraw shapes (so they sync, export and edit like anything else).
 * customData.mindboardQA = { pairId, role } ties the two boxes together.
 *
 *   Shift+Q / the "Q&A" button
 *     - nothing (or something unrelated) selected → new pair in the middle of the screen
 *     - a Q&A selected                            → new pair stacked under it
 *     - your own text or shape selected           → it becomes the question; an answer box is added
 *   While typing a question, ⌘/Ctrl+Enter jumps to its answer.
 *   While typing an answer, ⌘/Ctrl+Enter starts the next question underneath.
 */
import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawTextElement,
} from "@excalidraw/excalidraw/element/types";
import {
  arrowBetween,
  placeAnswerFor,
  placeNewPair,
  placePairBelow,
  type QaPlacement,
  type Rect,
} from "../../lib/qaLayout";

export const QA_KEY = "mindboardQA";
export type QaRole = "question" | "answer";
interface QaData {
  pairId: string;
  role: QaRole;
}

export const QA_COLORS = { question: "#ffec99", answer: "#b2f2bb" };

const CONTAINER_TYPES = new Set(["rectangle", "ellipse", "diamond"]);

export function qaData(el: ExcalidrawElement | undefined): QaData | null {
  const data = el?.customData?.[QA_KEY] as QaData | undefined;
  return data && typeof data.pairId === "string" ? data : null;
}

function randomId() {
  return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}

/** The question and answer elements of a pair. */
function findPair(all: readonly ExcalidrawElement[], pairId: string) {
  let question: ExcalidrawElement | undefined;
  let answer: ExcalidrawElement | undefined;
  for (const el of all) {
    if (el.isDeleted) continue;
    const data = qaData(el);
    if (data?.pairId !== pairId) continue;
    if (data.role === "question") question = el;
    else answer = el;
  }
  return { question, answer };
}

const rectOf = (el: ExcalidrawElement): Rect => ({ x: el.x, y: el.y, width: el.width, height: el.height });

/** Selected element, treating a box's label as the box. */
function singleSelection(all: readonly ExcalidrawElement[], appState: AppState) {
  const ids = Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]);
  const byId = new Map(all.map((el) => [el.id, el]));
  const picked = new Set<ExcalidrawElement>();
  for (const id of ids) {
    const el = byId.get(id);
    if (!el || el.isDeleted) continue;
    const container = el.type === "text" && el.containerId ? byId.get(el.containerId) : undefined;
    picked.add(container ?? el);
  }
  return picked.size === 1 ? [...picked][0] : null;
}

function styleFrom(appState: AppState) {
  return {
    strokeColor: appState.currentItemStrokeColor,
    strokeWidth: appState.currentItemStrokeWidth,
    roughness: appState.currentItemRoughness,
    fillStyle: "solid" as const,
    roundness: { type: 3 as const },
  };
}

function makeBox(rect: Rect, role: QaRole, pairId: string, appState: AppState) {
  const [box] = convertToExcalidrawElements(
    [
      {
        type: "rectangle",
        ...rect,
        ...styleFrom(appState),
        backgroundColor: QA_COLORS[role],
        customData: { [QA_KEY]: { pairId, role } },
      },
    ],
    { regenerateIds: false },
  );
  return box;
}

function makeArrow(question: ExcalidrawElement, answer: ExcalidrawElement, appState: AppState) {
  const { x, y, width } = arrowBetween(rectOf(question), rectOf(answer));
  const [arrow] = convertToExcalidrawElements(
    [
      {
        type: "arrow",
        x,
        y,
        width,
        height: 0,
        strokeColor: appState.currentItemStrokeColor,
        strokeWidth: appState.currentItemStrokeWidth,
        roughness: appState.currentItemRoughness,
        endArrowhead: "arrow",
      },
    ],
    { regenerateIds: false },
  );
  return {
    ...(arrow as ExcalidrawArrowElement),
    startBinding: { elementId: question.id, focus: 0, gap: 8 },
    endBinding: { elementId: answer.id, focus: 0, gap: 8 },
  } as ExcalidrawArrowElement;
}

/** Records that `arrow` is attached to `el`, so Excalidraw keeps it connected when either moves. */
function withArrow(el: ExcalidrawElement, arrowId: string, extra: Partial<ExcalidrawElement> = {}) {
  return newElementWith(el, {
    ...extra,
    boundElements: [...(el.boundElements ?? []), { id: arrowId, type: "arrow" as const }],
  });
}

/** Leaves room for Excalidraw to place them in the stacking order. */
const unordered = <T extends ExcalidrawElement>(el: T) => ({ ...el, index: null }) as unknown as T;

/**
 * Starts typing in a box or text, as if you'd selected it and pressed Enter.
 * With `alreadySelected`, the selection was set together with the change that
 * created the box, so it's all one undo step.
 */
function startEditing(api: ExcalidrawImperativeAPI, elementId: string, alreadySelected = false) {
  if (!alreadySelected) api.updateScene({ appState: { selectedElementIds: { [elementId]: true } } });
  setTimeout(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }, 30);
}

function centerOfView(appState: AppState) {
  const zoom = appState.zoom.value;
  return {
    x: appState.width / 2 / zoom - appState.scrollX,
    y: appState.height / 2 / zoom - appState.scrollY,
  };
}

/** Adds a Q&A pair as described at the top of this file. */
export function insertQA(api: ExcalidrawImperativeAPI) {
  const appState = api.getAppState();
  if (appState.editingTextElement) return;
  const all = api.getSceneElementsIncludingDeleted();
  const selected = singleSelection(all, appState);
  const selectedQa = qaData(selected ?? undefined);

  // Your own text or shape becomes the question.
  if (selected && !selectedQa && (selected.type === "text" || CONTAINER_TYPES.has(selected.type))) {
    const pairId = randomId();
    const answer = makeBox(placeAnswerFor(rectOf(selected)), "answer", pairId, appState);
    const arrow = makeArrow(selected, answer, appState);
    const question = withArrow(selected, arrow.id, {
      customData: { ...selected.customData, [QA_KEY]: { pairId, role: "question" } },
    });
    api.updateScene({
      elements: [
        ...all.map((el) => (el.id === question.id ? question : el)),
        unordered(withArrow(answer, arrow.id)),
        unordered(arrow),
      ],
      appState: { selectedElementIds: { [answer.id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    startEditing(api, answer.id, true);
    return;
  }

  let placement: QaPlacement;
  if (selectedQa) {
    const pair = findPair(all, selectedQa.pairId);
    placement = pair.question
      ? placePairBelow({
          question: rectOf(pair.question),
          answer: pair.answer ? rectOf(pair.answer) : undefined,
        })
      : placeNewPair(centerOfView(appState));
  } else {
    placement = placeNewPair(centerOfView(appState));
  }

  const pairId = randomId();
  const question = makeBox(placement.question, "question", pairId, appState);
  const answer = makeBox(placement.answer, "answer", pairId, appState);
  const arrow = makeArrow(question, answer, appState);
  api.updateScene({
    elements: [
      ...all,
      unordered(withArrow(question, arrow.id)),
      unordered(withArrow(answer, arrow.id)),
      unordered(arrow),
    ],
    appState: { selectedElementIds: { [question.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  startEditing(api, question.id, true);
}

function isWritable(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/** Keyboard flow: Shift+Q to add, ⌘/Ctrl+Enter to move question → answer → next question. */
export function installQA(getApi: () => ExcalidrawImperativeAPI | null) {
  const onKeyDown = (e: KeyboardEvent) => {
    const api = getApi();
    if (!api || e.isComposing) return;

    if (e.key === "Q" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !isWritable(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      insertQA(api);
      return;
    }

    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && isWritable(e.target)) {
      const appState = api.getAppState();
      const editing = appState.editingTextElement as ExcalidrawTextElement | null;
      if (!editing) return;
      const all = api.getSceneElementsIncludingDeleted();
      const container = editing.containerId ? all.find((el) => el.id === editing.containerId) : undefined;
      const data = qaData(container) ?? qaData(all.find((el) => el.id === editing.id));
      if (!data) return;
      // Let Excalidraw finish the text first (⌘/Ctrl+Enter is its "done" key), then move on.
      setTimeout(() => {
        const scene = api.getSceneElementsIncludingDeleted();
        const pair = findPair(scene, data.pairId);
        if (data.role === "question" && pair.answer) {
          startEditing(api, pair.answer.id);
        } else if (data.role === "answer" && pair.question) {
          api.updateScene({ appState: { selectedElementIds: { [pair.question.id]: true } } });
          setTimeout(() => insertQA(api), 30);
        }
      }, 30);
    }
  };
  document.addEventListener("keydown", onKeyDown, true);
  return () => document.removeEventListener("keydown", onKeyDown, true);
}
