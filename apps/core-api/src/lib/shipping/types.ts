export type ShippingProviderMode = "auto" | "bosta" | "jt" | "manual";
export type ResolvedProvider = "bosta" | "jt" | "manual";

export interface ShippingOrderInfo {
  orderId: number;
  customerName: string;
  customerPhone: string;
  codAmountEgp?: number;
  shippingAddress: {
    governorateName?: string;
    governorateCode?: string;
    city?: string | null;
    addressLine1?: string;
    addressLine2?: string | null;
    notes?: string | null;
  } | null;
}

export interface ShipmentOutcome {
  provider: ResolvedProvider;
  trackingNumber: string;
  labelUrl?: string | null;
  note: string;
}
