import { returns, findIndexById } from "./data.js";
import { ReturnRequest, RequestStatus, ShippingStatus } from "./types.js";

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------
const $ = <T extends Element = Element>(sel: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(sel);
const overlayRoot = $("#overlayRoot") as HTMLElement;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  html?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

function escapeHtml(str: string): string {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

// ---------------------------------------------------------------------------
// Overlay stack — right-slide modal "deck", mirrors the Angular
// ModalContainerComponent: newest push is active (full panel, right edge),
// the previous one peeks from behind (clickable to re-activate), anything
// deeper is hidden until it's back within two of the top.
// ---------------------------------------------------------------------------
const PEEK_WIDTH = 48;
const GAP = 8;
const OPACITY_STEP = 0.15;

type PanelSize = "sm" | "md" | "lg" | "xl";

interface StackEntry {
  host: HTMLElement; // .modal-host wrapper
  panel: HTMLElement; // .modal-panel inner card
  enableStack: boolean; // whether this entry should show a peeking sibling behind it
}

const stack: StackEntry[] = []; // index 0 = active/top
let backdropEl: HTMLElement | null = null;
let deckEl: HTMLElement | null = null;

function ensureBackdrop(): { backdrop: HTMLElement; deck: HTMLElement } {
  if (backdropEl && deckEl) return { backdrop: backdropEl, deck: deckEl };
  backdropEl = el("div", "modal-backdrop");
  deckEl = el("div", "modal-deck");
  backdropEl.appendChild(deckEl);
  backdropEl.addEventListener("mousedown", (e) => {
    if (e.target === backdropEl) closeTop();
  });
  overlayRoot.appendChild(backdropEl);
  return { backdrop: backdropEl, deck: deckEl };
}

function teardownBackdropIfEmpty() {
  if (stack.length === 0 && backdropEl) {
    backdropEl.remove();
    backdropEl = null;
    deckEl = null;
  }
}

/** Pushes a new panel onto the deck. Returns the .modal-panel element to fill with content. */
function pushPanel(size: PanelSize, opts: { enableStack?: boolean } = {}): HTMLElement {
  const { deck } = ensureBackdrop();
  const host = el("div", "modal-host");
  const panel = el("div", `modal-panel panel-${size}`);
  host.appendChild(panel);
  // Start fully off-screen to the right so the entrance transition (driven by
  // the very next layoutStack() call, which sets the real `right` value) has
  // a "from" state to animate from — this is what makes the slide-in smooth
  // instead of the panel just appearing already in place.
  host.style.right = `-${9999}px`;
  host.style.opacity = "0";
  deck.appendChild(host);

  const entry: StackEntry = { host, panel, enableStack: opts.enableStack ?? true };
  stack.unshift(entry);

  host.addEventListener(
    "click",
    (e) => {
      if (stack[0]?.host === host) return; // already active, ignore
      e.stopPropagation();
      e.preventDefault();
      activateEntry(entry);
    },
    true // capture phase: must run before a nested push (triggered by this same click) can reorder the stack
  );

  // Force a layout flush so the browser registers the off-screen starting
  // position above as a real, separate style state before we move it to its
  // resting position — otherwise the two style writes collapse into one and
  // there's nothing for the CSS transition to interpolate between.
  void host.offsetWidth;
  layoutStack();
  return panel;
}

function activateEntry(entry: StackEntry) {
  const idx = stack.indexOf(entry);
  if (idx <= 0) return;
  stack.splice(idx, 1);
  stack.unshift(entry);
  layoutStack();
}

function layoutStack() {
  const activeEntry = stack[0];
  const stackEnabled = activeEntry?.enableStack ?? false;
  const visibleInactive = stackEnabled ? Math.min(stack.length - 1, 2) : 0;

  stack.forEach((entry, index) => {
    const { host, panel } = entry;
    host.classList.remove("host-active", "host-inactive", "host-hidden");
    const width = panel.getBoundingClientRect().width || panel.offsetWidth;

    if (index === 0) {
      // Active panel: flush against the right edge, shifted left just
      // enough to leave room for any peeking siblings behind it.
      host.classList.add("host-active");
      const right = GAP + (visibleInactive > 0 ? (PEEK_WIDTH + GAP) * visibleInactive : 0);
      host.style.right = `${right}px`;
      host.style.opacity = "1";
    } else if (stackEnabled && index <= visibleInactive) {
      // Inactive/peeking panel: pushed almost entirely off-screen to the
      // right, leaving only a PEEK_WIDTH-wide sliver in view. Deeper layers
      // fan out further so each shows its own thin sliver behind the last.
      host.classList.add("host-inactive");
      const opacity = Math.max(0.45, 1 - (index - 1) * OPACITY_STEP);
      const right = -(width - PEEK_WIDTH) - (PEEK_WIDTH + GAP) * (index - 1);
      host.style.right = `${right}px`;
      host.style.opacity = `${opacity}`;
    } else {
      host.classList.add("host-hidden");
      host.style.right = `${-(width + 40)}px`;
      host.style.opacity = "0";
    }
  });
}

function closeEntry(entry: StackEntry) {
  const idx = stack.indexOf(entry);
  if (idx === -1) return;
  entry.host.classList.add("host-closing");
  window.setTimeout(() => {
    stack.splice(idx, 1);
    entry.host.remove();
    layoutStack();
    teardownBackdropIfEmpty();
  }, 200);
}

function closeTop() {
  if (stack[0]) closeEntry(stack[0]);
}

function closeAll() {
  stack.slice().forEach((entry) => {
    entry.host.remove();
  });
  stack.length = 0;
  teardownBackdropIfEmpty();
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && stack.length) closeTop();
});

// Lightweight centered overlay used only for the image/video lightbox.
function pushLightbox(content: HTMLElement) {
  const backdrop = el("div", "lightbox-backdrop");
  backdrop.appendChild(content);
  backdrop.addEventListener("mousedown", (e) => {
    if (e.target === backdrop) backdrop.remove();
  });
  overlayRoot.appendChild(backdrop);
  return backdrop;
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
const toastEl = $("#toast") as HTMLElement;
const toastTextEl = $("#toastText") as HTMLElement;
let toastTimer: number | undefined;

function showToast(message: string) {
  toastTextEl.textContent = message;
  toastEl.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 4200);
}
($("#toastClose") as HTMLElement).addEventListener("click", () => toastEl.classList.remove("show"));

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------
function statusBadge(status: RequestStatus): string {
  const map: Record<RequestStatus, { cls: string; label: string }> = {
    "Pending Approval": { cls: "badge-pending", label: "Pending Approval" },
    Approved: { cls: "badge-approved", label: "Approved" },
    Rejected: { cls: "badge-rejected", label: "Rejected" },
    Resolved: { cls: "badge-resolved", label: "Resolved" },
    Expired: { cls: "badge-expired", label: "Expired" },
  };
  const m = map[status];
  return `<span class="badge ${m.cls}"><span class="dot"></span>${m.label}</span>`;
}

function shippingBadge(status: ShippingStatus): string {
  if (status === "None") return "";
  return `<span class="badge badge-shipping"><span class="dot"></span>${status}</span>`;
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------
const tableBody = $("#tableBody") as HTMLElement;
const searchInput = $("#searchInput") as HTMLInputElement;
const tabsEl = $("#tabs") as HTMLElement;
let activeTab = "All Request";
let query = "";
const selectedStatusFilters = new Set<string>();

function matchesTab(r: ReturnRequest): boolean {
  if (activeTab === "All Request") return true;
  if (activeTab === "Pending Approval") return r.requestStatus === "Pending Approval";
  if (activeTab === "Approved") return r.requestStatus === "Approved" || r.requestStatus === "Resolved";
  if (activeTab === "Rejected") return r.requestStatus === "Rejected";
  return true;
}

function matchesStatusFilter(r: ReturnRequest): boolean {
  if (selectedStatusFilters.size === 0) return true;
  return selectedStatusFilters.has(r.requestStatus) || selectedStatusFilters.has(r.shippingStatus);
}

function matchesQuery(r: ReturnRequest): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    r.id.toLowerCase().includes(q) ||
    r.productName.toLowerCase().includes(q) ||
    r.customer.name.toLowerCase().includes(q)
  );
}

function renderTable() {
  const rows = returns.filter((r) => matchesTab(r) && matchesQuery(r) && matchesStatusFilter(r));
  tableBody.innerHTML = "";

  if (rows.length === 0) {
    const tr = el(
      "tr",
      "",
      `<td colspan="6" style="padding:40px;text-align:center;color:var(--ink-400)">No return requests match this view.</td>`
    );
    tableBody.appendChild(tr);
    return;
  }

  for (const r of rows) {
    const tr = el("tr");
    tr.dataset.id = r.id;
    tr.innerHTML = `
      <td><span class="cell-id"><input type="checkbox" onclick="event.stopPropagation()" /> ${r.id}</span></td>
      <td><span class="cell-status">${statusBadge(r.requestStatus)}${shippingBadge(r.shippingStatus)}</span></td>
      <td class="cell-muted">${r.requestDate}</td>
      <td class="${r.refundType === "None" ? "cell-muted" : ""}">${r.refundType === "None" ? "—" : r.refundType}</td>
      <td class="cell-amount">${r.refundAmount}</td>
      <td style="position:relative">
        <button class="row-menu-btn" type="button" aria-label="Row actions" data-row-menu="${r.id}">⋯</button>
      </td>
    `;
    tr.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      if (target.closest("[data-row-menu]")) return;
      openReturnDetails(findIndexById(r.id));
    });
    tableBody.appendChild(tr);
  }

  tableBody.querySelectorAll<HTMLButtonElement>("[data-row-menu]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openRowMenu(btn, btn.dataset.rowMenu as string);
    });
  });
}

tabsEl.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".tab[data-filter]");
  if (!btn) return;
  tabsEl.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
  btn.classList.add("active");
  activeTab = btn.dataset.filter as string;
  renderTable();
});

searchInput.addEventListener("input", () => {
  query = searchInput.value.trim();
  renderTable();
});

// ---------------------------------------------------------------------------
// Row action menu ("...")
// ---------------------------------------------------------------------------
function closeFloatingMenus() {
  document.querySelectorAll(".row-menu, .dropdown-menu").forEach((m) => m.remove());
}
document.addEventListener("click", closeFloatingMenus);
// Floating menus are `position: fixed` at coordinates measured once, so they
// detach from their anchor as soon as the viewport moves — dismiss them on
// resize/orientation change and on any scroll outside the menu itself.
window.addEventListener("resize", closeFloatingMenus);
window.addEventListener(
  "scroll",
  (e) => {
    if ((e.target as HTMLElement)?.closest?.(".row-menu, .dropdown-menu")) return;
    closeFloatingMenus();
  },
  true
);

/**
 * Position an already-appended floating menu under `anchor`, clamped to stay
 * inside the viewport. Without the clamp a menu anchored near the right edge
 * (or near the bottom on a short/mobile viewport) renders half off-screen.
 * `align: "right"` lines the menu's right edge up with the anchor's.
 */
function placeFloating(menu: HTMLElement, anchor: HTMLElement, align: "left" | "right" = "left") {
  const PAD = 8;
  const rect = anchor.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.maxWidth = `${Math.max(160, window.innerWidth - PAD * 2)}px`;

  // offsetWidth/Height are 0 under jsdom; fall back to the CSS min-width.
  const mw = menu.offsetWidth || 190;
  const mh = menu.offsetHeight || 0;

  let left = align === "right" ? rect.right - mw : rect.left;
  left = Math.min(Math.max(PAD, left), Math.max(PAD, window.innerWidth - mw - PAD));

  // Flip above the anchor when there isn't room below.
  let top = rect.bottom + 6;
  if (mh && top + mh > window.innerHeight - PAD) {
    top = Math.max(PAD, rect.top - mh - 6);
  }

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function openRowMenu(anchor: HTMLElement, id: string) {
  closeFloatingMenus();
  const idx = findIndexById(id);
  const r = returns[idx];
  const menu = el(
    "div",
    "row-menu",
    `
    <button data-act="view">👁 View Details</button>
    <button data-act="refund">💵 View Refund Details</button>
    ${r.requestStatus === "Pending Approval" ? `<button data-act="reject" class="danger">✕ Reject Request</button>` : ""}
  `
  );
  document.body.appendChild(menu);
  placeFloating(menu, anchor, "right");
  menu.addEventListener("click", (e) => {
    e.stopPropagation();
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]")?.dataset.act;
    if (act === "view") openReturnDetails(idx);
    if (act === "refund") openRefundPanel(idx);
    if (act === "reject") openRejectModal(idx);
    menu.remove();
  });
}

// ---------------------------------------------------------------------------
// Return Details modal
// ---------------------------------------------------------------------------
function buildProofThumb(p: ReturnRequest["proofs"][number], onOpen: () => void): HTMLElement {
  const wrap = el("div", "proof-thumb");
  wrap.style.cursor = "pointer";
  wrap.innerHTML = `
    <div class="swatch" style="background:${p.swatch}"></div>
    ${p.kind === "video" ? `<div class="proof-play">▶</div>` : ""}
    ${p.kind === "video" && p.duration ? `<div class="proof-duration">${p.duration}</div>` : ""}
    <div class="proof-label">${escapeHtml(p.label)}</div>
  `;
  wrap.addEventListener("click", onOpen);
  return wrap;
}

function openLightbox(p: ReturnRequest["proofs"][number]) {
  const box = el(
    "div",
    "lightbox",
    `
    <button class="lb-close" data-close>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
    </button>
    <div class="lb-surface" style="background:${p.swatch}">
      <span class="lb-label">${escapeHtml(p.label)}${p.duration ? " · " + p.duration : ""}</span>
      ${p.kind === "video" ? `<div class="lb-playbtn">▶</div>` : ""}
    </div>
  `
  );
  const backdrop = pushLightbox(box);
  box.querySelector("[data-close]")!.addEventListener("click", () => backdrop.remove());
}

function renderReturnDetailsSkeleton(container: HTMLElement, index: number, total: number) {
  container.innerHTML = `
    <div class="rd-head">
      <h2>Return Details</h2>
      <div class="rd-nav">
        <span>Return ${index + 1} out of ${total}</span>
        <div class="rd-nav-btns">
          <button class="icon-sq" disabled>‹</button>
          <button class="icon-sq" disabled>›</button>
        </div>
      </div>
      <button class="close-x" id="rdClose">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="rd-body">
      <div class="rd-col-left">
        <div class="skel skel-row" style="width:36%;height:16px"></div>
        <div class="skel skel-row" style="width:52%"></div>
        <div class="skel skel-block" style="height:52px;margin:16px 0"></div>
        <div class="skel skel-row" style="width:26%"></div>
        <div class="skel skel-block" style="height:44px;margin-bottom:16px"></div>
        <div class="skel skel-row" style="width:26%"></div>
        <div class="skel skel-block" style="height:90px"></div>
      </div>
      <div class="rd-col-right">
        <div class="skel skel-row" style="width:44%"></div>
        <div class="skel skel-row" style="width:72%"></div>
        <div class="skel skel-row" style="width:60%"></div>
        <div class="skel skel-row" style="width:66%"></div>
        <div class="skel skel-block" style="height:56px;margin:16px 0"></div>
        <div class="skel skel-block" style="height:96px"></div>
      </div>
    </div>
    <div class="rd-foot">
      <span class="learn">Learn more about</span>
      <div class="rd-foot-actions"></div>
    </div>
  `;
  ($("#rdClose", container) as HTMLElement).addEventListener("click", () => closeAll());
}

function renderReturnDetails(container: HTMLElement, index: number) {
  const r = returns[index];
  const total = returns.length;

  const canAct = r.requestStatus === "Pending Approval" || r.requestStatus === "Approved";
  const primaryLabel = r.requestStatus === "Pending Approval" ? "Approve" : "Product Inspected";

  container.innerHTML = `
    <div class="rd-head">
      <h2>Return Details</h2>
      <div class="rd-nav">
        <span>Return ${index + 1} out of ${total}</span>
        <div class="rd-nav-btns">
          <button class="icon-sq" id="rdPrev" ${index === 0 ? "disabled" : ""}>‹</button>
          <button class="icon-sq" id="rdNext" ${index === total - 1 ? "disabled" : ""}>›</button>
        </div>
      </div>
      <button class="close-x" id="rdClose">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>

    <div class="rd-body">
      <div class="rd-col-left">
        <div>
          <div class="rd-id-row">${r.id} ${statusBadge(r.requestStatus)}${shippingBadge(r.shippingStatus)}</div>
          <div class="rd-meta">Request date ${r.requestDateFull} &nbsp;·&nbsp; From <a href="#">${escapeHtml(r.fromCustomer)}</a></div>
        </div>

        <div>
          <p class="section-title">Product</p>
          <div class="product-card">
            <div class="product-thumb" style="background:linear-gradient(135deg,#e9ecef,#cfd4da)"></div>
            <div>
              <div class="product-name">${escapeHtml(r.productName)}</div>
              <div class="product-meta">SKU: ${escapeHtml(r.productSku)}</div>
              <div class="product-meta">${escapeHtml(r.productVariant)} &nbsp;·&nbsp; Quantity ${r.productQty}</div>
            </div>
          </div>
        </div>

        <div>
          <p class="section-title">Return Reason</p>
          <div class="reason-box">${escapeHtml(r.returnReason)}</div>
        </div>

        <div>
          <p class="section-title">Return Proof</p>
          <div class="proof-grid" id="proofGrid">
            ${r.proofs.length === 0 ? `<span class="proof-empty">No proof submitted by customer.</span>` : ""}
          </div>
        </div>

        ${
          r.paymentRefunded
            ? `<div>
                <p class="section-title">Payment Refunded ${
                  !r.paymentRefunded.refunded ? '<span class="pay-flag">Not Refunded</span>' : ""
                }</p>
                <div class="pay-table">
                  <div class="pay-row"><span>Subtotal</span><span>${r.paymentRefunded.subtotal}</span></div>
                  <div class="pay-row"><span>Discount</span><span>${r.paymentRefunded.discount}</span></div>
                  <div class="pay-row total"><span>Total</span><span>${r.paymentRefunded.total}</span></div>
                </div>
              </div>`
            : ""
        }

        <div>
          <div class="timeline-head">
            <p class="section-title" style="margin-bottom:0">Timeline</p>
            <div style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-500);font-weight:500">
              Show comments <button class="toggle on" id="commentsToggle"></button>
            </div>
          </div>
          <div class="comment-input">
            <input type="text" placeholder="Leave a comment" />
            <span class="cm-icons">📎 #</span>
          </div>
          <p class="timeline-hint">Only you and other staff can see the comment</p>
          ${r.activity
            .map((a) => `<div class="activity-item"><span class="dot"></span>${escapeHtml(a.text)} <span class="activity-time">· ${a.time}</span></div>`)
            .join("")}
        </div>
      </div>

      <div class="rd-col-right">
        <div>
          <p class="section-title">Order Details</p>
          <div class="info-list">
            <div class="info-row"><span class="k">Order ID</span><span class="v">📦 ${r.order.orderId}</span></div>
            <div class="info-row"><span class="k">Status Order</span><span class="v">
              <span class="badge badge-approved" style="margin-right:4px"><span class="dot"></span>${r.order.paid ? "Paid" : "Unpaid"}</span>
              <span class="badge badge-shipping"><span class="dot"></span>${r.order.fulfilled ? "Fulfilled" : "Unfulfilled"}</span>
            </span></div>
            <div class="info-row"><span class="k">Order Date</span><span class="v">📅 ${r.order.orderDate}</span></div>
            <div class="info-row"><span class="k">Total Amount</span><span class="v">${r.order.totalAmount}</span></div>
            <div class="info-row"><span class="k">Order Channel</span><span class="v">🏬 ${r.order.orderChannel}</span></div>
          </div>
          <a class="view-order-link" href="#">View Order →</a>
        </div>

        <div>
          <p class="section-title">Customer Details</p>
          <div class="customer-row">
            <div class="cust-avatar" style="background:${r.customer.avatarColor}">${r.customer.initials}</div>
            <div>
              <div class="cust-name">${escapeHtml(r.customer.name)}</div>
              <div class="cust-orders">Total ${r.customer.totalOrders} order${r.customer.totalOrders === 1 ? "" : "s"}</div>
            </div>
          </div>
          <div class="chip-row">
            <span class="info-chip">✉ ${r.customer.email}</span>
            <span class="info-chip">☎ ${r.customer.phone}</span>
          </div>
        </div>

        <div>
          <p class="section-title">Notes</p>
          <textarea class="notes-box" placeholder="Leave a note">${escapeHtml(r.notes)}</textarea>
        </div>
      </div>
    </div>

    <div class="rd-foot">
      <span class="learn">Learn more about <a href="#">Return Order</a></span>
      <div class="rd-foot-actions">
        ${
          canAct
            ? `<button class="btn-danger-text" id="rdReject">Reject</button>
               <button class="btn btn-primary" id="rdApprove">${primaryLabel}</button>`
            : `<span style="font-size:12px;color:var(--ink-400)">This request is ${r.requestStatus.toLowerCase()} — no further action needed.</span>`
        }
      </div>
    </div>
  `;

  // proof thumbs
  const grid = $("#proofGrid", container) as HTMLElement;
  r.proofs.forEach((p) => grid.appendChild(buildProofThumb(p, () => openLightbox(p))));

  // wire controls
  ($("#rdClose", container) as HTMLElement).addEventListener("click", closeAll);
  const prevBtn = $("#rdPrev", container) as HTMLButtonElement;
  const nextBtn = $("#rdNext", container) as HTMLButtonElement;
  prevBtn.addEventListener("click", () => {
    if (index === 0) return;
    renderReturnDetailsSkeleton(container, index - 1, total);
    window.setTimeout(() => renderReturnDetails(container, index - 1), 260);
  });
  nextBtn.addEventListener("click", () => {
    if (index >= total - 1) return;
    renderReturnDetailsSkeleton(container, index + 1, total);
    window.setTimeout(() => renderReturnDetails(container, index + 1), 260);
  });

  const toggle = $("#commentsToggle", container) as HTMLElement;
  toggle.addEventListener("click", () => toggle.classList.toggle("on"));

  if (canAct) {
    ($("#rdReject", container) as HTMLElement).addEventListener("click", () => openRejectModal(index));
    ($("#rdApprove", container) as HTMLElement).addEventListener("click", () => openComposeModal(index));
  }
}

function openReturnDetails(index: number) {
  closeAll();
  const panel = pushPanel("xl", { enableStack: true });
  panel.classList.add("rd-modal");
  renderReturnDetailsSkeleton(panel, index, returns.length);
  window.setTimeout(() => renderReturnDetails(panel, index), 420);
}

// ---------------------------------------------------------------------------
// Reject modal
// ---------------------------------------------------------------------------
function openRejectModal(index: number) {
  const r = returns[index];
  const modal = pushPanel("sm", { enableStack: true });
  modal.classList.add("cm-modal");
  modal.innerHTML = `
    <div class="cm-head">
      <div class="cm-head-icon reject">✕</div>
      <div class="cm-head-text">
        <h2>Reject Return request</h2>
        <p>Reject this return request and notify ${escapeHtml(r.customer.name)}.</p>
      </div>
      <button class="close-x" id="rjClose">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="reject-body">
      <p class="field-label">Reason for rejection</p>
      <textarea class="reject-textarea" id="rjReason" placeholder="e.g. Return window has expired, item shows signs of misuse...">${
        r.requestStatus === "Expired" ? "Return window has expired for this request." : ""
      }</textarea>
    </div>
    <div class="cm-foot">
      <span class="learn">Learn more about <a href="#">Rejecting requests</a></span>
      <div class="cm-foot-actions">
        <button class="btn-text" id="rjCancel">Cancel</button>
        <button class="btn" style="background:var(--red);color:#fff" id="rjConfirm">Reject Request</button>
      </div>
    </div>
  `;
  ($("#rjClose", modal) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#rjCancel", modal) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#rjConfirm", modal) as HTMLElement).addEventListener("click", () => {
    r.requestStatus = "Rejected";
    r.shippingStatus = "None";
    closeAll();
    renderTable();
    showToast(`RMA request has been rejected and ${r.customer.name.split(" ")[0]} was notified.`);
  });
}

// ---------------------------------------------------------------------------
// Approve / Compose email modal
// ---------------------------------------------------------------------------
const TONES = ["Friendly", "Formal", "Empathetic"];
const TEMPLATES = ["Blank Template", "Approval Template", "Refund Confirmation"];

function openComposeModal(index: number) {
  const r = returns[index];
  const wasApproved = r.requestStatus === "Approved";
  const subject = `Quick Update on Your Order #${r.order.orderId.replace(/\D/g, "")} - Fikri Store`;

  const modal = pushPanel("md", { enableStack: true });
  modal.classList.add("cm-modal");
  modal.innerHTML = `
    <div class="cm-head">
      <div class="cm-head-icon">📦</div>
      <div class="cm-head-text">
        <h2>${wasApproved ? "Confirm Product Inspected" : "Approve Return request"}</h2>
        <p>${wasApproved ? "Confirm inspection and close out this return." : "Approve return request to confirm and process the item return."}</p>
      </div>
      <button class="close-x" id="cmClose">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>

    <div class="cm-body">
      <div class="cm-field"><span class="k">To</span><span class="v">${r.customer.email}</span><span class="aux">Cc Bcc</span></div>
      <div class="cm-field"><span class="k">Subject</span><span class="v" id="cmSubject" contenteditable="true">${subject}</span><span class="aux">120</span></div>

      <div class="template-row">
        <button class="select-fake" id="cmTemplateSelect">Template email <span class="chev">▾</span></button>
        <button class="btn btn-ghost" id="cmSaveTemplate" style="padding:7px 12px">Save Template</button>
      </div>

      <div class="msg-area" id="cmMessage" contenteditable="true" data-placeholder="Your message..."></div>

      <div id="aiPanelSlot"></div>
      <div id="attachSlot" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"></div>
    </div>

    <div class="cm-toolbar">
      <button class="tb-icon" title="Bold"><b>B</b></button>
      <button class="tb-icon" id="cmAttach" title="Attach file">📎</button>
      <button class="tb-icon" title="Insert link">🔗</button>
      <button class="tb-icon" title="Insert image">🖼</button>
      <button class="tb-icon" title="Signature">✒</button>
      <div class="tb-sep"></div>
      <div class="tb-right">
        <button class="tb-ai-toggle" id="cmAskAi">✨ Ask AI</button>
        <button class="tb-preview" id="cmPreview">Preview Email</button>
      </div>
    </div>

    <div class="cm-foot">
      <span class="learn">Learn more about <a href="#">Notification</a></span>
      <div class="cm-foot-actions">
        <button class="btn-text" id="cmCancel">Cancel</button>
        <button class="btn btn-primary" id="cmConfirm">Confirm</button>
      </div>
    </div>
  `;

  const msgArea = $("#cmMessage", modal) as HTMLElement;
  applyPlaceholder(msgArea);

  // template select cycles through fake options
  let templateIdx = 0;
  ($("#cmTemplateSelect", modal) as HTMLElement).addEventListener("click", (e) => {
    templateIdx = (templateIdx + 1) % TEMPLATES.length;
    (e.currentTarget as HTMLElement).innerHTML = `${TEMPLATES[templateIdx]} <span class="chev">▾</span>`;
  });
  ($("#cmSaveTemplate", modal) as HTMLElement).addEventListener("click", () => showToast("Template saved."));

  ($("#cmClose", modal) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#cmCancel", modal) as HTMLElement).addEventListener("click", () => closeTop());

  ($("#cmAttach", modal) as HTMLElement).addEventListener("click", () => openFileLibrary(modal));

  ($("#cmPreview", modal) as HTMLElement).addEventListener("click", () => openPreviewEmail(r, subject, msgArea.innerHTML));

  const askAiBtn = $("#cmAskAi", modal) as HTMLElement;
  askAiBtn.addEventListener("click", () => {
    const slot = $("#aiPanelSlot", modal) as HTMLElement;
    if (slot.children.length) {
      slot.innerHTML = "";
      askAiBtn.classList.remove("active");
      return;
    }
    askAiBtn.classList.add("active");
    slot.appendChild(buildAiPanel(r, msgArea));
  });

  ($("#cmConfirm", modal) as HTMLElement).addEventListener("click", () => {
    if (wasApproved) {
      r.requestStatus = "Resolved";
      r.shippingStatus = "Received";
    } else {
      r.requestStatus = "Approved";
      r.shippingStatus = "Sending";
    }
    closeAll();
    renderTable();
    showToast(
      wasApproved
        ? "Success! Product inspection confirmed and refund released."
        : "Success! Approve request has been successfully processed."
    );
  });
}

function applyPlaceholder(area: HTMLElement) {
  const ph = area.dataset.placeholder || "";
  const showGhostIfEmpty = () => {
    if (area.textContent!.trim() === "") {
      area.innerHTML = `<span class="ph-ghost" style="color:var(--ink-400)">${ph}</span>`;
    }
  };
  const clearGhost = () => {
    if (area.querySelector(".ph-ghost")) area.innerHTML = "";
  };
  area.addEventListener("focus", clearGhost);
  area.addEventListener("blur", showGhostIfEmpty);
  showGhostIfEmpty();
}

function buildAiPanel(r: ReturnRequest, msgArea: HTMLElement): HTMLElement {
  let toneIdx = 0;
  let templateIdx = 0;
  const panel = el(
    "div",
    "ai-panel",
    `
    <div class="ai-panel-tabs">
      <button class="ai-mini-select" id="aiTone">🎨 Select tone <span class="chev">▾</span></button>
      <button class="ai-mini-select" id="aiTemplate">📄 Template <span class="chev">▾</span></button>
    </div>
    <div id="aiPromptSlot">
      <div class="ai-prompt-row">
        <input type="text" id="aiPrompt" placeholder="What would you like me to do for you?" />
        <button class="ai-generate" id="aiGenerate">✨ Generate</button>
      </div>
    </div>
  `
  );
  ($("#aiTone", panel) as HTMLElement).addEventListener("click", (e) => {
    toneIdx = (toneIdx + 1) % TONES.length;
    (e.currentTarget as HTMLElement).innerHTML = `🎨 ${TONES[toneIdx]} <span class="chev">▾</span>`;
  });
  ($("#aiTemplate", panel) as HTMLElement).addEventListener("click", (e) => {
    templateIdx = (templateIdx + 1) % TEMPLATES.length;
    (e.currentTarget as HTMLElement).innerHTML = `📄 ${TEMPLATES[templateIdx]} <span class="chev">▾</span>`;
  });

  const wirePromptRow = () => {
    ($("#aiGenerate", panel) as HTMLElement).addEventListener("click", () => {
      const slot = $("#aiPromptSlot", panel) as HTMLElement;
      slot.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 0;color:var(--ink-500);font-size:12.5px">
          <div class="ai-spinner"></div>
          Generating text…
        </div>
      `;
      window.setTimeout(() => {
        msgArea.innerHTML =
          `Dear <span class="var-chip">Customer_name</span>,<br><br>` +
          `We've approve your return request for <span class="var-chip">Order_ID</span>.<br><br>` +
          `For any questions, reach us at support@ecommerce.id or +1 123 545 234.<br>` +
          `As an apology, enjoy FREE SHIPPING on your next purchase with code: FAST1234.<br><br>` +
          `Sincerely,<br><span class="var-chip">Store_name</span>`;
        slot.innerHTML = `
          <div class="ai-prompt-row">
            <input type="text" id="aiPrompt" placeholder="What would you like me to do for you?" />
            <button class="ai-generate" id="aiGenerate">✨ Generate</button>
          </div>
        `;
        wirePromptRow();
      }, 750);
    });
  };
  wirePromptRow();

  return panel;
}

function openPreviewEmail(r: ReturnRequest, subject: string, bodyHtml: string) {
  const rendered = bodyHtml
    .replace(/<span class="var-chip">Customer_name<\/span>/g, escapeHtml(r.customer.name))
    .replace(/<span class="var-chip">Order_ID<\/span>/g, escapeHtml(r.order.orderId))
    .replace(/<span class="var-chip">Store_name<\/span>/g, "Fikri Store")
    .replace(/<span class="ph-ghost"[^>]*>.*?<\/span>/g, "<em style='color:var(--ink-400)'>(empty message)</em>");

  const modal = pushPanel("md", { enableStack: true });
  modal.classList.add("cm-modal");
  modal.innerHTML = `
    <div class="cm-head">
      <div class="cm-head-icon">👁</div>
      <div class="cm-head-text"><h2>Preview Email</h2><p>This is how ${escapeHtml(r.customer.name)} will see this message.</p></div>
      <button class="close-x" id="pvClose">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="cm-body">
      <div class="cm-field"><span class="k">To</span><span class="v">${r.customer.email}</span></div>
      <div class="cm-field"><span class="k">Subject</span><span class="v">${escapeHtml(subject)}</span></div>
      <div class="msg-area" style="background:var(--ink-50);line-height:1.7">${rendered || "<em style='color:var(--ink-400)'>(empty message)</em>"}</div>
    </div>
    <div class="cm-foot">
      <span class="learn"></span>
      <div class="cm-foot-actions"><button class="btn btn-ghost" id="pvBack">Back to edit</button></div>
    </div>
  `;
  ($("#pvClose", modal) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#pvBack", modal) as HTMLElement).addEventListener("click", () => closeTop());
}

// ---------------------------------------------------------------------------
// File Library modal
// ---------------------------------------------------------------------------
interface LibFile { name: string; icon: string; color: string; owner: string; ownerInit: string; ownerColor: string; modified: string; size: string; }
const LIBRARY_FILES: LibFile[] = [
  { name: "Return_Instruction", icon: "📁", color: "#F5A524", owner: "Yahyo", ownerInit: "Y", ownerColor: "#7C6FE0", modified: "30 minutes ago", size: "1.2 GB" },
  { name: "ProjectProposal", icon: "📁", color: "#F5A524", owner: "Panji", ownerInit: "P", ownerColor: "#12B76A", modified: "1 hours ago", size: "920 MB" },
  { name: "ProjectProposal.pdf", icon: "📄", color: "#E5484D", owner: "Raihan", ownerInit: "R", ownerColor: "#3E7BFA", modified: "30 minutes ago", size: "123 MB" },
  { name: "LogoDesign.png", icon: "🖼", color: "#3E7BFA", owner: "Fauzan", ownerInit: "F", ownerColor: "#F2662E", modified: "04 Mar 2024", size: "156 MB" },
  { name: "ProjectTimeline.xlsx", icon: "📊", color: "#12B76A", owner: "Ardhi", ownerInit: "A", ownerColor: "#7C6FE0", modified: "12 Feb 2024", size: "18 MB" },
  { name: "Return_Instruction.docx", icon: "📄", color: "#3E7BFA", owner: "Tea", ownerInit: "T", ownerColor: "#E5484D", modified: "12 Jan 2024", size: "21 MB" },
];

function openFileLibrary(composeModal: HTMLElement) {
  const modal = pushPanel("lg", { enableStack: true });
  modal.classList.add("fl-modal");
  modal.innerHTML = `
    <div class="fl-head">File Library
      <button class="close-x" id="flClose">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>
    <div class="fl-body">
      <div class="fl-side">
        <p class="rail-label">Library</p>
        <a class="rail-link active" href="#">📄 Recent</a>
        <a class="rail-link" href="#">📁 Folder</a>
        <a class="rail-link" href="#">🗂 My File</a>
        <a class="rail-link" href="#">🗃 All File</a>
        <p class="rail-label" style="margin-top:16px">Integration</p>
        <a class="rail-link" href="#">📦 Dropbox</a>
        <a class="rail-link" href="#">🟢 Google Drive</a>
        <a class="rail-link" href="#">☁ One Drive</a>
      </div>
      <div class="fl-main">
        <div class="fl-main-head"><h3>Recent</h3></div>
        <div class="fl-toolbar">
          <div class="fl-search">🔍 <input type="text" placeholder="Search" /></div>
          <button class="chip" style="padding:6px 10px">Recent ▾</button>
          <button class="chip" style="padding:6px 10px">View All ▾</button>
        </div>
        <table class="fl-table">
          <thead><tr><th></th><th>Name</th><th>Owner</th><th>Last Modified</th><th>Size</th><th></th></tr></thead>
          <tbody id="flBody"></tbody>
        </table>
      </div>
    </div>
    <div class="fl-foot">
      <button class="btn-text" id="flCancel">Cancel</button>
      <button class="btn btn-primary" id="flSave">Save</button>
    </div>
  `;

  const body = $("#flBody", modal) as HTMLElement;
  LIBRARY_FILES.forEach((f, i) => {
    const tr = el(
      "tr",
      "",
      `
      <td><input type="checkbox" data-file-check ${i === 0 ? "checked" : ""} /></td>
      <td><span class="fl-file-name"><span class="fl-icon" style="background:${f.color}">${f.icon}</span>${f.name}</span></td>
      <td><span class="fl-owner"><span class="mini-avatar" style="background:${f.ownerColor}">${f.ownerInit}</span>${f.owner}</span></td>
      <td class="cell-muted">${f.modified}</td>
      <td class="cell-muted">${f.size}</td>
      <td>⋯</td>
    `
    );
    body.appendChild(tr);
  });

  ($("#flClose", modal) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#flCancel", modal) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#flSave", modal) as HTMLElement).addEventListener("click", () => {
    const checked = Array.from(modal.querySelectorAll<HTMLInputElement>("[data-file-check]"))
      .map((c, i) => (c.checked ? LIBRARY_FILES[i] : null))
      .filter(Boolean) as LibFile[];
    const slot = $("#attachSlot", composeModal) as HTMLElement;
    slot.innerHTML = checked
      .map((f) => `<span class="info-chip">📎 ${f.name}</span>`)
      .join("");
    closeTop();
    if (checked.length) showToast(`${checked.length} file${checked.length > 1 ? "s" : ""} attached.`);
  });
}

// ---------------------------------------------------------------------------
// Refund Details side panel
// ---------------------------------------------------------------------------
function openRefundPanel(index: number) {
  const r = returns[index];
  const panel = pushPanel("sm", { enableStack: true });
  panel.classList.add("rf-panel");
  panel.innerHTML = `
    <div class="rf-head">
      Refund Details
      <div class="rf-head-actions">
        <button class="icon-sq" title="Share">⇪</button>
        <button class="icon-sq" title="More">⋯</button>
        <button class="close-x" id="rfClose">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        </button>
      </div>
    </div>
    <div class="rf-body">
      <div class="rf-amount-card">
        <div><div class="lab">Total Refund Request</div><div class="amt">${r.refundAmount}</div></div>
        <div class="rf-amount-icon">💳</div>
      </div>
      <div class="rf-reason">
        <p class="section-title">Reason</p>
        ${escapeHtml(r.returnReason)}
      </div>

      <p class="field-label">Refund Option</p>
      <div class="radio-row" id="refundOptions">
        <label class="radio-opt selected" data-opt="full"><input type="radio" name="rfopt" checked /> Full Refund</label>
        <label class="radio-opt" data-opt="partial"><input type="radio" name="rfopt" /> Partial Refund</label>
        <label class="radio-opt" data-opt="none"><input type="radio" name="rfopt" /> No Refund</label>
      </div>

      <p class="field-label">Message</p>
      <textarea class="rf-message" placeholder="Add message">I hope this message finds you well. I am writing to request a refund for the ${escapeHtml(r.productName)} that I purchased.</textarea>

      <label class="check-row"><input type="checkbox" checked /> Send refund info to customer now</label>

      <div class="rf-activity-head">
        <p class="section-title" style="margin-bottom:0">Activity</p>
        <span class="filters-activity">Filters Activity ▾</span>
      </div>
      <div class="comment-input">
        <input type="text" placeholder="Leave a comment" />
        <span class="cm-icons">📎 #</span>
      </div>
      <p class="timeline-hint">Only you and other staff can see the comment</p>
      ${r.activity.map((a) => `<div class="activity-item"><span class="dot"></span>${escapeHtml(a.text)} <span class="activity-time">· ${a.time}</span></div>`).join("")}
    </div>
    <div class="rf-foot">
      <span class="learn">Learn more about <a href="#">Refunds</a></span>
      <div class="cm-foot-actions">
        <button class="btn-text" id="rfCancel">Cancel</button>
        <button class="btn btn-primary" id="rfConfirm">Refund</button>
      </div>
    </div>
  `;

  const options = $("#refundOptions", panel) as HTMLElement;
  options.addEventListener("click", (e) => {
    const opt = (e.target as HTMLElement).closest<HTMLElement>(".radio-opt");
    if (!opt) return;
    options.querySelectorAll(".radio-opt").forEach((o) => {
      o.classList.remove("selected");
      (o.querySelector("input") as HTMLInputElement).checked = false;
    });
    opt.classList.add("selected");
    (opt.querySelector("input") as HTMLInputElement).checked = true;
  });

  ($("#rfClose", panel) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#rfCancel", panel) as HTMLElement).addEventListener("click", () => closeTop());
  ($("#rfConfirm", panel) as HTMLElement).addEventListener("click", () => {
    r.requestStatus = "Resolved";
    r.shippingStatus = r.shippingStatus === "None" ? "Received" : r.shippingStatus;
    closeTop();
    renderTable();
    showToast("Success! Refund has been processed for " + r.customer.name.split(" ")[0] + ".");
  });
}

// ---------------------------------------------------------------------------
// Shipping Status filter chip (multi-select checkbox dropdown, matches
// the reference screenshots: checking an option live-filters the table and
// turns the chip into a dark active pill)
// ---------------------------------------------------------------------------
const SHIPPING_FILTER_OPTIONS = ["Pending Approval", "Approved", "Sending", "Rejected", "Received"];

function renderShippingChipLabel() {
  const chip = $("#shippingStatusChip") as HTMLElement;
  if (selectedStatusFilters.size === 0) {
    chip.className = "chip";
    chip.innerHTML = `Shipping Status <span class="chev">▾</span>`;
  } else {
    chip.className = "chip chip-dark";
    const label =
      selectedStatusFilters.size === 1 ? [...selectedStatusFilters][0] : `${selectedStatusFilters.size} selected`;
    chip.innerHTML = `${label} <span class="chev">▾</span>`;
  }
}

($("#shippingStatusChip") as HTMLElement).addEventListener("click", (e) => {
  e.stopPropagation();
  const alreadyOpen = document.querySelector(".dropdown-menu[data-shipping-menu]");
  closeFloatingMenus();
  if (alreadyOpen) return; // toggle off on second click

  const anchor = e.currentTarget as HTMLElement;
  const menu = el(
    "div",
    "dropdown-menu",
    SHIPPING_FILTER_OPTIONS.map(
      (o) => `
        <label class="dropdown-item checkbox-item">
          <input type="checkbox" data-v="${o}" ${selectedStatusFilters.has(o) ? "checked" : ""} /> ${o}
        </label>`
    ).join("")
  );
  menu.setAttribute("data-shipping-menu", "1");
  document.body.appendChild(menu);
  placeFloating(menu, anchor);

  menu.addEventListener("click", (ev) => ev.stopPropagation());
  menu.addEventListener("change", (ev) => {
    const input = ev.target as HTMLInputElement;
    const v = input.dataset.v as string;
    if (input.checked) selectedStatusFilters.add(v);
    else selectedStatusFilters.delete(v);
    renderShippingChipLabel();
    renderTable();
  });
});

// ---------------------------------------------------------------------------
// Refund Status filter chip (small dropdown demo)
// ---------------------------------------------------------------------------
($("#refundStatusChip") as HTMLElement).addEventListener("click", (e) => {
  e.stopPropagation();
  closeFloatingMenus();
  const anchor = e.currentTarget as HTMLElement;
  const options = ["All", "Refunded", "Not Refunded", "Partial"];
  const menu = el(
    "div",
    "dropdown-menu",
    options.map((o) => `<div class="dropdown-item" data-v="${o}">${o}</div>`).join("")
  );
  document.body.appendChild(menu);
  placeFloating(menu, anchor);
  menu.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const v = (ev.target as HTMLElement).closest<HTMLElement>("[data-v]")?.dataset.v;
    if (v) {
      anchor.innerHTML = `${v === "All" ? "Refund Status" : v} <span class="chev">▾</span>`;
    }
    menu.remove();
  });
});

// ---------------------------------------------------------------------------
// Misc top-level buttons
// ---------------------------------------------------------------------------
($("#createRequestBtn") as HTMLElement).addEventListener("click", () => {
  showToast("Create Request form would open here — not part of this preview.");
});
($("#collapseBtn") as HTMLElement)?.addEventListener("click", () => {
  document.querySelector(".sidebar")?.classList.toggle("collapsed");
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
renderTable();
