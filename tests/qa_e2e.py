"""Q&A cards in a real browser. Usage: qa_e2e.py <app_url> <out_dir>"""
import sys, os
from playwright.sync_api import sync_playwright

APP, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name, detail)

SCENE_JS = """async (id) => {
  const db = await new Promise((res) => { const r = indexedDB.open('mindboard'); r.onsuccess = () => res(r.result); });
  const s = await new Promise((res) => { const r = db.transaction('scenes').objectStore('scenes').get(id); r.onsuccess = () => res(r.result); });
  db.close();
  const tab = s.tabs.filter(t => !t.deleted).sort((a, b) => a.order - b.order)[0];
  return tab.elements.filter(e => !e.isDeleted);
}"""

with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get("PW_CHANNEL") or None)
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(APP + "/")
    page.get_by_role("button", name="New mindboard").first.click()
    page.wait_for_url("**/project/*"); page.wait_for_selector(".excalidraw canvas"); page.wait_for_timeout(800)
    pid = page.url.split("/project/")[1]
    kb = page.keyboard

    def scene():
        page.wait_for_function("document.querySelector('.mb-save')?.innerText.includes('Saved')", timeout=8000)
        page.wait_for_timeout(300)
        return page.evaluate(SCENE_JS, pid)

    def editing():
        return page.locator(".excalidraw-wysiwyg").count() == 1

    def qa(els):
        """{pairId: {question, answer, qtext, atext, arrows}}"""
        by_id = {e["id"]: e for e in els}
        pairs = {}
        for e in els:
            d = (e.get("customData") or {}).get("mindboardQA")
            if not d: continue
            pair = pairs.setdefault(d["pairId"], {})
            pair[d["role"]] = e
            label = next((t for t in els if t["type"] == "text" and t.get("containerId") == e["id"]), None)
            pair[d["role"][0] + "text"] = label["originalText"] if label else (e.get("originalText") if e["type"] == "text" else "")
        for pair in pairs.values():
            q, a = pair.get("question"), pair.get("answer")
            pair["arrows"] = [e for e in els if e["type"] == "arrow" and q and a
                              and (e.get("startBinding") or {}).get("elementId") == q["id"]
                              and (e.get("endBinding") or {}).get("elementId") == a["id"]]
        return pairs

    # 1. button -> question editing; Ctrl+Enter -> answer; Ctrl+Enter -> next question
    page.get_by_role("button", name="Add Q&A").click()
    page.wait_for_selector(".excalidraw-wysiwyg", timeout=3000)
    check("Q&A button starts typing the question", editing())
    kb.type("What is a closure?")
    kb.press("Control+Enter"); page.wait_for_timeout(400)
    check("Ctrl+Enter moves to the answer", editing())
    kb.type("A function that remembers the variables around it.")
    kb.press("Control+Enter"); page.wait_for_timeout(500)
    check("Ctrl+Enter in an answer starts the next question", editing())
    kb.type("Why use one?")
    kb.press("Escape"); page.wait_for_timeout(300)

    pairs = qa(scene())
    check("two Q&A pairs created", len(pairs) == 2, str(len(pairs)))
    first = next((p_ for p_ in pairs.values() if p_.get("qtext") == "What is a closure?"), None)
    second = next((p_ for p_ in pairs.values() if p_.get("qtext") == "Why use one?"), None)
    check("question and answer text landed in the right boxes",
          first and first.get("atext") == "A function that remembers the variables around it.", first and first.get("atext"))
    check("answer sits to the right of its question",
          first and first["answer"]["x"] > first["question"]["x"] + first["question"]["width"])
    check("boxes are coloured (question yellow, answer green)",
          first and first["question"]["backgroundColor"] == "#ffec99" and first["answer"]["backgroundColor"] == "#b2f2bb")
    check("an arrow connects question to answer", first and len(first["arrows"]) == 1)
    check("the next question stacks below", first and second and second["question"]["y"] > first["question"]["y"] + first["question"]["height"]
          and abs(second["question"]["x"] - first["question"]["x"]) < 1)
    page.screenshot(path=f"{OUT}/qa1-flow.png")

    # 2. move the question box: the arrow stays attached
    q = first["question"]
    kb.press("Escape"); page.mouse.click(1300, 850)
    arrow_before = first["arrows"][0]["x"]
    # drag the question box by its corner area (inside the box, away from the label)
    # convert scene coords to screen: read scroll/zoom from the editor's saved appState
    view = page.evaluate("""async (id) => {
      const db = await new Promise((res) => { const r = indexedDB.open('mindboard'); r.onsuccess = () => res(r.result); });
      const s = await new Promise((res) => { const r = db.transaction('scenes').objectStore('scenes').get(id); r.onsuccess = () => res(r.result); });
      db.close(); const t = s.tabs[0].appState; return { sx: t.scrollX ?? 0, sy: t.scrollY ?? 0, z: (t.zoom && t.zoom.value) || 1 };
    }""", pid)
    canvas = page.locator(".excalidraw .excalidraw__canvas.interactive").bounding_box() or page.locator(".excalidraw canvas").first.bounding_box()
    def to_screen(x, y): return canvas["x"] + (x + view["sx"]) * view["z"], canvas["y"] + (y + view["sy"]) * view["z"]
    gx, gy = to_screen(q["x"] + 12, q["y"] + 12)
    page.mouse.move(gx, gy); page.mouse.down(); page.mouse.move(gx, gy + 80, steps=8); page.mouse.up()
    page.wait_for_timeout(500)
    moved = qa(scene())
    m = moved.get(next(k for k, v in pairs.items() if v is first))
    check("moving a question keeps the arrow attached", m and len(m["arrows"]) == 1)
    check("…and the box actually moved", m and m["question"]["y"] > q["y"] + 40, m and (m["question"]["y"], q["y"]))

    # 3. Shift+Q with your own text selected: it becomes the question
    kb.press("Escape"); page.mouse.click(1300, 850)
    kb.press("t"); page.mouse.click(200, 780); kb.type("Big-O of binary search?"); kb.press("Escape")
    page.wait_for_timeout(300)
    kb.press("Shift+Q"); page.wait_for_timeout(400)
    check("Shift+Q on your text adds an answer box and starts typing it", editing())
    kb.type("O(log n)"); kb.press("Escape"); page.wait_for_timeout(300)
    pairs = qa(scene())
    mine = next((p_ for p_ in pairs.values() if p_.get("question", {}).get("type") == "text"), None)
    check("your text became the question", mine and mine.get("qtext") == "Big-O of binary search?")
    check("…with its answer and arrow", mine and mine.get("atext") == "O(log n)" and len(mine["arrows"]) == 1, mine and mine.get("atext"))

    # 4. Shift+Q with nothing selected, then undo removes the whole card
    kb.press("Escape"); page.mouse.click(1300, 850); page.wait_for_timeout(200)
    before = len(qa(scene()))
    kb.press("Shift+Q"); page.wait_for_timeout(400)
    check("Shift+Q with nothing selected adds a new card", editing())
    kb.type("Temporary question"); kb.press("Escape"); page.wait_for_timeout(300)
    check("new card saved", len(qa(scene())) == before + 1)
    kb.press("Control+z"); page.wait_for_timeout(500)
    after_one = qa(scene())
    check("first undo removes what you typed", len(after_one) == before + 1
          and not any(v.get("qtext") == "Temporary question" for v in after_one.values()))
    kb.press("Control+z"); page.wait_for_timeout(500)
    check("second undo removes the card", len(qa(scene())) == before, str(len(qa(scene()))))

    # 5. Main menu entry
    page.locator(".excalidraw .main-menu-trigger, .excalidraw [data-testid='main-menu-trigger']").first.click()
    check("main menu has 'New Q&A'", page.get_by_text("New Q&A").count() >= 1)
    kb.press("Escape")
    page.screenshot(path=f"{OUT}/qa2-final.png")

    real = [e for e in errors if "workers for subsetting" not in e]
    check("no page errors", not real, "; ".join(real[:3]))
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
