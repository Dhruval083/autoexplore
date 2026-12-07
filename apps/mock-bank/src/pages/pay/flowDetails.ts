import { flowKinds, type FlowKind } from '../../app/screens';
import type { StringKey } from '../../i18n/strings';

export interface FlowDetails {
  /** Name of the flow, as on its card. */
  name: StringKey;
  /** Address of the form the flow starts with. */
  form: string;
  /** True when Confirm asks for a one-time password first. */
  otp: boolean;
}

/** What the shared review and result pages need to know about each pay and transfer flow. */
export const flowDetails: Record<FlowKind, FlowDetails> = {
  paynow: { name: 'pay.card.paynow', form: '/payNow', otp: true },
  own: { name: 'pay.card.own', form: '/transferToOwnAccount', otp: false },
  other: { name: 'pay.card.other', form: '/transferToOtherAccount', otp: true },
  overseas: { name: 'pay.card.overseas', form: '/transferOverseas', otp: true },
  bills: { name: 'pay.card.bill', form: '/payBills', otp: true },
};

/** The flow a review or result address belongs to: "/reviewAndConfirm/paynow" gives "paynow". */
export function flowKindOf(pathname: string): FlowKind | undefined {
  const last = pathname.replace(/\/+$/, '').split('/').pop();
  return flowKinds.find((kind) => kind === last);
}
