import { carrierGold, carrierIsland, carrierOutline } from "./carrierSymbol";

export function CarrierLegend() {
  return <svg width="12" height="16" viewBox="-10 -24 20 48" aria-hidden="true">
    <path d={carrierOutline} fill={carrierGold} />
    <path d={carrierIsland} fill="#513b16" />
  </svg>;
}
