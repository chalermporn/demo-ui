/**
 * Smoke test — drives the real UI in a happy-dom document under `bun test`.
 *
 * Unlike the old jsdom script this imports `src/main.ts` directly (Bun runs TS
 * natively), so there is no bundling step and no chance of testing a different
 * artifact than the one you edited.
 *
 * The steps are SEQUENTIAL AND STATEFUL — each `test()` builds on the previous
 * one (step 9 checks the approve done in step 8). Bun runs tests within a file
 * in order; filtering to a single step with `-t` will generally fail.
 */
import { test, expect, beforeAll } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

// URL rather than a string path: this project's directory name contains a
// space, which a raw `.pathname` would hand back percent-encoded.
const root = new URL("..", import.meta.url);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let doc: Document;

beforeAll(async () => {
  await GlobalRegistrator.register({
    url: "http://localhost/index.html",
    width: 1280,
    height: 900,
    // The page links Google Fonts and the stylesheet; tests assert on DOM, not
    // paint, so keep them from hitting the network.
    // handleDisabledFileLoadingAsSuccess keeps the blocked <link> tags from
    // spraying NotSupportedError stacks over otherwise-passing output.
    settings: {
      disableCSSFileLoading: true,
      disableJavaScriptFileLoading: true,
      handleDisabledFileLoadingAsSuccess: true,
    },
  });

  const html = await Bun.file(new URL("index.html", root)).text();
  document.documentElement.innerHTML = html
    .replace(/[\s\S]*?<html[^>]*>/, "")
    .replace("</html>", "")
    // main.ts is imported below instead of loaded as a <script>
    .replace('<script type="module" src="dist/main.js"></script>', "");

  doc = document;
  await import(new URL("src/main.ts", root).href);
  await wait(100);
});

const $ = <T extends Element = Element>(sel: string) => doc.querySelector(sel) as T;
const click = (elm: Element | null) => {
  if (!elm) throw new Error("cannot click a missing element");
  elm.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};

test("1. table renders every request", () => {
  expect(doc.querySelectorAll("#tableBody tr").length).toBe(12);
});

test("2. clicking a row opens Return Details (skeleton, then content)", async () => {
  click(doc.querySelectorAll("#tableBody tr")[0]);
  await wait(20);
  expect($(".rd-modal")).toBeTruthy();

  await wait(500);
  const modal = $(".rd-modal");
  expect(modal.textContent).toContain("RMA-202412");
  expect(modal.textContent).toContain("Macbook Pro");
});

test("3. proof thumbnail opens and closes the lightbox", async () => {
  click($(".rd-modal .proof-thumb"));
  await wait(20);
  expect($(".lightbox")).toBeTruthy();

  click($(".lightbox [data-close]"));
  await wait(20);
  expect($(".lightbox")).toBeNull();
});

test("4. next arrow navigates to the following request", async () => {
  click($("#rdNext"));
  await wait(350);
  expect($(".rd-modal").textContent).toContain("RMA-202423");
});

test("5. Approve stacks the compose modal over a peeking Return Details", async () => {
  click($("#rdApprove"));
  await wait(20);

  expect($(".cm-modal").textContent).toContain("Approve Return request");
  expect(doc.querySelectorAll(".modal-host.host-active").length).toBe(1);
  expect(doc.querySelectorAll(".modal-host.host-inactive").length).toBe(1);
  expect($(".modal-host.host-active .cm-modal")).toBeTruthy();
  expect($(".modal-host.host-inactive .rd-modal")).toBeTruthy();
});

test("5b. clicking a peeking panel re-activates it instead of duplicating", async () => {
  click($(".modal-host.host-inactive"));
  await wait(20);
  expect($(".modal-host.host-active .rd-modal")).toBeTruthy();

  const peekingCompose = [...doc.querySelectorAll(".modal-host.host-inactive")].find((h) =>
    h.querySelector(".cm-modal")
  );
  expect(peekingCompose).toBeTruthy();

  click(peekingCompose!);
  await wait(20);
  expect($(".modal-host.host-active .cm-modal")).toBeTruthy();
});

test("6. Ask AI generates a message with variable chips", async () => {
  click($("#cmAskAi"));
  await wait(20);
  expect($(".ai-panel")).toBeTruthy();

  click($("#aiGenerate"));
  await wait(800);
  expect($("#cmMessage").innerHTML).toContain("var-chip");
});

test("7. File Library attaches a file", async () => {
  click($("#cmAttach"));
  await wait(20);
  expect($(".fl-modal")).toBeTruthy();

  click($("#flSave"));
  await wait(260);
  expect($(".fl-modal")).toBeNull();
  expect($("#attachSlot").textContent).toContain("Return_Instruction");
});

test("8. Confirm closes every panel and shows the toast", async () => {
  click($("#cmConfirm"));
  await wait(20);
  expect($(".cm-modal")).toBeNull();
  expect($(".rd-modal")).toBeNull();
  expect($("#toast").classList.contains("show")).toBe(true);
});

test("9. the table reflects the approval", () => {
  const row = [...doc.querySelectorAll<HTMLTableRowElement>("#tableBody tr")].find(
    (tr) => tr.dataset.id === "RMA-202423"
  );
  expect(row?.textContent).toContain("Approved");
});

test("10. row menu opens the refund panel", async () => {
  click($("#tableBody tr [data-row-menu]"));
  await wait(20);
  expect($('[data-act="refund"]')).toBeTruthy();

  click($('[data-act="refund"]'));
  await wait(20);
  expect($(".rf-panel")).toBeTruthy();

  click($("#rfConfirm"));
  await wait(260);
  expect($(".rf-panel")).toBeNull();
});

test("11. status tab filters the table", async () => {
  click([...doc.querySelectorAll<HTMLElement>(".tab")].find((t) => t.dataset.filter === "Rejected")!);
  await wait(20);

  const rows = doc.querySelectorAll("#tableBody tr");
  expect(rows.length).toBe(1);
  expect(rows[0].textContent).toContain("RMA-202434");
});

test("12. search filters by product name", async () => {
  click([...doc.querySelectorAll<HTMLElement>(".tab")].find((t) => t.dataset.filter === "All Request")!);
  await wait(20);

  const search = $<HTMLInputElement>("#searchInput");
  search.value = "keyboard";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(20);

  const rows = doc.querySelectorAll("#tableBody tr");
  expect(rows.length).toBe(1);
  expect(rows[0].textContent).toContain("RMA-202434");
});

test("13. Shipping Status checkboxes live-filter the table", async () => {
  const search = $<HTMLInputElement>("#searchInput");
  search.value = "";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(20);

  click($("#shippingStatusChip"));
  await wait(20);

  const received = [
    ...doc.querySelectorAll<HTMLInputElement>('.dropdown-menu[data-shipping-menu] input[type="checkbox"]'),
  ].find((i) => i.dataset.v === "Received");
  expect(received).toBeTruthy();

  received!.checked = true;
  received!.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(20);

  const rows = [...doc.querySelectorAll("#tableBody tr")];
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((tr) => tr.textContent?.includes("Received"))).toBe(true);
  expect($("#shippingStatusChip").classList.contains("chip-dark")).toBe(true);
});
