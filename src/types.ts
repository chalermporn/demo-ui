// ---------------------------------------------------------------------------
// Domain types for the Return & Refund dashboard
// ---------------------------------------------------------------------------

export type RequestStatus =
  | "Pending Approval"
  | "Approved"
  | "Rejected"
  | "Resolved"
  | "Expired";

export type ShippingStatus =
  | "Delivered"
  | "Sending"
  | "Received"
  | "None";

export type RefundType = "Full Refund" | "Partial Refund" | "No Refund" | "None";

export type ProofKind = "image" | "video";

export interface ReturnProof {
  kind: ProofKind;
  label: string;
  /** background gradient used as a stand-in thumbnail (no binary assets) */
  swatch: string;
  duration?: string; // for videos, e.g. "3:28"
}

export interface OrderDetails {
  orderId: string;
  paid: boolean;
  fulfilled: boolean;
  orderDate: string;
  totalAmount: string;
  orderChannel: string;
}

export interface CustomerDetails {
  name: string;
  initials: string;
  avatarColor: string;
  totalOrders: number;
  email: string;
  phone: string;
}

export interface PaymentRefunded {
  subtotal: string;
  discount: string;
  total: string;
  refunded: boolean;
}

export interface ReturnRequest {
  id: string; // RMA-xxxxxx
  requestStatus: RequestStatus;
  shippingStatus: ShippingStatus;
  requestDate: string; // display string, e.g. "08 Jul 2024"
  refundType: RefundType;
  refundAmount: string; // display string, e.g. "$350.00"

  requestDateFull: string; // "Feb 04, 2023"
  fromCustomer: string;

  productName: string;
  productSku: string;
  productVariant: string;
  productQty: number;

  returnReason: string;
  proofs: ReturnProof[];
  paymentRefunded?: PaymentRefunded;

  order: OrderDetails;
  customer: CustomerDetails;

  notes: string;

  activity: { text: string; time: string }[];
}
