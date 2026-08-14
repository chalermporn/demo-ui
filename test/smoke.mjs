import { JSDOM } from "jsdom";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const bundleJs = fs.readFileSync(path.join(root, "test/bundle.js"), "utf8");
const html = fs
  .readFileSync(path.join(root, "index.html"), "utf8")
  .replace('<script type="module" src="dist/main.js"></script>', `<script>${bundleJs}</script>`);

const dom = new JSDOM(html, {
  url: "http://localhost/index.html",
  runScripts: "dangerously",
  resources: "usable",
  pretendToBeVisual: true,
});

const { window } = dom;

// jsdom doesn't implement these; stub them so our code doesn't throw.
window.scrollTo = () => {};
window.HTMLElement.prototype.animate ??= () => ({ finished: Promise.resolve() });

let errored = false;
window.addEventListener("error", (e) => {
  errored = true;
  console.error("RUNTIME ERROR:", e.error?.stack || e.message);
});

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  // module scripts execute async; give it a tick
  await wait(200);

  const doc = window.document;
  const assert = (cond, msg) => {
    if (!cond) throw new Error("ASSERT FAILED: " + msg);
    console.log("OK:", msg);
  };

  // 1. Table populated
  const rows = doc.querySelectorAll("#tableBody tr");
  assert(rows.length === 12, `table has 12 rows (got ${rows.length})`);

  // 2. Click first row -> Return Details modal opens (skeleton first, then real content)
  rows[0].dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  let modal = doc.querySelector(".rd-modal");
  assert(!!modal, "Return Details modal opened (skeleton)");
  await wait(500);
  modal = doc.querySelector(".rd-modal");
  assert(modal.textContent.includes("RMA-202412"), "modal shows correct RMA id");
  assert(modal.textContent.includes("Macbook Pro"), "modal shows product name");

  // 3. Click a proof thumbnail -> lightbox opens
  const proofThumb = modal.querySelector(".proof-thumb");
  assert(!!proofThumb, "proof thumbnail present");
  proofThumb.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  let lightbox = doc.querySelector(".lightbox");
  assert(!!lightbox, "lightbox opened");
  lightbox.querySelector("[data-close]").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  assert(!doc.querySelector(".lightbox"), "lightbox closed");

  // 4. Navigate next
  modal = doc.querySelector(".rd-modal");
  const nextBtn = modal.querySelector("#rdNext");
  nextBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(350);
  modal = doc.querySelector(".rd-modal");
  assert(modal.textContent.includes("RMA-202423"), "next navigated to RMA-202423");

  // 5. Click Approve -> compose modal opens, Return Details peeks behind it (stack)
  const approveBtn = modal.querySelector("#rdApprove");
  assert(!!approveBtn, "approve button present");
  approveBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  let compose = doc.querySelector(".cm-modal");
  assert(!!compose, "compose modal opened");
  assert(compose.textContent.includes("Approve Return request"), "compose modal title correct");

  const activeHosts = doc.querySelectorAll(".modal-host.host-active");
  const inactiveHosts = doc.querySelectorAll(".modal-host.host-inactive");
  assert(activeHosts.length === 1, `exactly one active (right-slide) panel (got ${activeHosts.length})`);
  assert(inactiveHosts.length === 1, `Return Details peeks as one inactive panel behind compose (got ${inactiveHosts.length})`);
  assert(activeHosts[0].querySelector(".cm-modal") !== null, "the compose modal is the active/front panel");
  assert(inactiveHosts[0].querySelector(".rd-modal") !== null, "Return Details is the peeking panel");

  // clicking the peeking panel should bring it back to front (activateEntry)
  inactiveHosts[0].dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  assert(
    doc.querySelector(".modal-host.host-active").querySelector(".rd-modal") !== null,
    "clicking the peeking Return Details panel activates it"
  );
  // compose is now the peeking (inactive) panel — click it to bring it back to front
  // rather than opening a second duplicate compose modal
  const peekingCompose = [...doc.querySelectorAll(".modal-host.host-inactive")].find(
    (h) => h.querySelector(".cm-modal") !== null
  );
  assert(!!peekingCompose, "compose modal is now the peeking panel");
  peekingCompose.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  compose = doc.querySelector(".modal-host.host-active").querySelector(".cm-modal");
  assert(!!compose, "compose modal re-activated to front via peek click");

  // 6. Click Ask AI -> panel appears, Generate -> content filled
  compose.querySelector("#cmAskAi").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  assert(!!doc.querySelector(".ai-panel"), "AI panel opened");
  doc.querySelector("#aiGenerate").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(800);
  const msgArea = doc.querySelector("#cmMessage");
  assert(msgArea.innerHTML.includes("var-chip"), "AI generated content with variable chips");

  // 7. Attach -> File Library modal opens, select + save
  compose.querySelector("#cmAttach").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  let fileLib = doc.querySelector(".fl-modal");
  assert(!!fileLib, "file library modal opened");
  fileLib.querySelector("#flSave").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(260);
  assert(!doc.querySelector(".fl-modal"), "file library closed after save");
  assert(doc.querySelector("#attachSlot").textContent.includes("Return_Instruction"), "attached file chip shown");

  // 8. Confirm approve -> toast shown, modals closed, status updated
  doc.querySelector("#cmConfirm").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  assert(!doc.querySelector(".cm-modal") && !doc.querySelector(".rd-modal"), "all modals closed after confirm");
  assert(doc.querySelector("#toast").classList.contains("show"), "success toast shown");

  // 9. Table reflects updated status
  const updatedRow = [...doc.querySelectorAll("#tableBody tr")].find((tr) => tr.dataset.id === "RMA-202423");
  assert(updatedRow.textContent.includes("Approved"), "row status updated to Approved in table");

  // 10. Row menu -> Refund panel
  const anyRow = doc.querySelector("#tableBody tr");
  const menuBtn = anyRow.querySelector("[data-row-menu]");
  menuBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  const refundAct = doc.querySelector('[data-act="refund"]');
  assert(!!refundAct, "row menu shows refund action");
  refundAct.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  assert(!!doc.querySelector(".rf-panel"), "refund panel opened");
  doc.querySelector("#rfConfirm").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(260);
  assert(!doc.querySelector(".rf-panel"), "refund panel closed after confirm");

  // 11. Tab filter works
  const rejectedTab = [...doc.querySelectorAll(".tab")].find((t) => t.dataset.filter === "Rejected");
  rejectedTab.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  const visibleRows = doc.querySelectorAll("#tableBody tr");
  assert(visibleRows.length === 1 && visibleRows[0].textContent.includes("RMA-202434"), "Rejected tab filters correctly");

  // 12. Search works
  [...doc.querySelectorAll(".tab")].find((t) => t.dataset.filter === "All Request").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  doc.querySelector("#searchInput").value = "keyboard";
  doc.querySelector("#searchInput").dispatchEvent(new window.Event("input", { bubbles: true }));
  await wait(20);
  const searched = doc.querySelectorAll("#tableBody tr");
  assert(searched.length === 1 && searched[0].textContent.includes("RMA-202434"), "search filters by product name");

  // 13. Shipping Status checkbox dropdown filters live
  doc.querySelector("#searchInput").value = "";
  doc.querySelector("#searchInput").dispatchEvent(new window.Event("input", { bubbles: true }));
  await wait(20);
  doc.querySelector("#shippingStatusChip").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(20);
  const receivedCheckbox = [...doc.querySelectorAll('.dropdown-menu[data-shipping-menu] input[type="checkbox"]')].find(
    (i) => i.dataset.v === "Received"
  );
  assert(!!receivedCheckbox, "Shipping Status dropdown shows Received option");
  receivedCheckbox.checked = true;
  receivedCheckbox.dispatchEvent(new window.Event("change", { bubbles: true }));
  await wait(20);
  const filteredRows = doc.querySelectorAll("#tableBody tr");
  const allReceived = [...filteredRows].every((tr) => tr.textContent.includes("Received"));
  assert(filteredRows.length > 0 && allReceived, "checking 'Received' live-filters the table to matching rows");
  assert(doc.querySelector("#shippingStatusChip").classList.contains("chip-dark"), "chip turns into an active dark pill");

  if (errored) {
    console.error("\n❌ Smoke test finished WITH runtime errors logged above.");
    process.exit(1);
  }
  console.log("\n✅ All smoke tests passed, no runtime errors.");
}

run().catch((e) => {
  console.error("❌ SMOKE TEST FAILED:", e.message);
  process.exit(1);
});
