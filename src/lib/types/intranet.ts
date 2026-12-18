// Payload the Suavenet intranet sends. Signed with INTRANET_SECRET (SHA-256 HMAC, hex) in x-intranet-signature.
export interface IntranetAlertPayload {
  source: 'intranet';
  kind: string; // what happened, for example "it-request"
  title: string; // short summary shown as the card title
  subtitle?: string; // shown after "Suavenet" in the card header
  message?: string; // longer body text
  severity: 'info' | 'success' | 'warning' | 'error';
  url?: string; // link back to the record in the intranet
  buttonText?: string; // label for the link button, defaults to "Open"
  fields?: { label: string; value: string }[]; // key/value context
  timestamp: string; // ISO 8601; requests more than 5 minutes off are rejected
}
