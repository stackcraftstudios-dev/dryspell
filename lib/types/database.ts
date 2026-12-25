export type RagStatus = "green" | "yellow" | "red";
export type IntegrationStatus = "connected" | "revoked" | "error";
export type ClientStatus = "active" | "archived";
export type SuggestionStatus = "pending" | "confirmed" | "dismissed";
export type SignalType =
  | "reply_latency"
  | "champion_loss"
  | "engagement_drop"
  | "payment_delay"
  | "risk_language";
export type SignalSeverity = "info" | "warn" | "alarm";
export type InvoiceSource = "manual" | "sheets";
export type DraftKind = "reengagement" | "checkin";
export type DraftTone = "friendly" | "firm" | "short";
export type DraftStatus = "proposed" | "approved" | "dismissed";

export interface SignalWeights {
  reply_latency: number;
  champion_loss: number;
  engagement_drop: number;
  payment_delay: number;
  risk_language: number;
}

export const DEFAULT_SIGNAL_WEIGHTS: SignalWeights = {
  reply_latency: 30,
  champion_loss: 20,
  engagement_drop: 20,
  payment_delay: 20,
  risk_language: 10,
};

export interface ProfileRow {
  id: string;
  full_name: string | null;
  timezone: string;
  digest_day: "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
  digest_hour: number;
  signal_weights: SignalWeights;
  llm_consent: boolean;
  content_analysis_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface GmailIntegrationPublicRow {
  id: string;
  user_id: string;
  gmail_address: string;
  token_expires_at: string | null;
  sync_cursor: string | null;
  last_synced_at: string | null;
  status: IntegrationStatus;
  scopes: string[];
  daily_sync_count: number;
  daily_sync_reset_at: string;
  sheets_connected: boolean;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientRow {
  id: string;
  user_id: string;
  name: string;
  primary_domain: string;
  status: ClientStatus;
  baseline_reply_hours: number | null;
  baseline_inbound_per_30d: number | null;
  primary_contact_email: string | null;
  health_score: number | null;
  rag: RagStatus | null;
  slipping: boolean;
  scored_at: string | null;
  last_inbound_at: string | null;
  last_alert_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientSuggestionRow {
  id: string;
  user_id: string;
  domain: string;
  sample_contact_email: string | null;
  sample_contact_name: string | null;
  message_count_30d: number;
  status: SuggestionStatus;
  created_at: string;
  updated_at: string;
}

export interface ContactRow {
  id: string;
  user_id: string;
  client_id: string;
  email: string;
  display_name: string | null;
  is_primary: boolean;
  last_inbound_at: string | null;
  inbound_count_90d: number;
  inbound_count_30d: number;
  inbound_count_prev_30d: number;
  first_seen_at: string;
  cc_thread_count: number;
  created_at: string;
  updated_at: string;
}

export interface ThreadStatRow {
  id: string;
  user_id: string;
  client_id: string;
  thread_id: string;
  last_activity_at: string;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  inbound_count: number;
  outbound_count: number;
  avg_inbound_reply_hours: number | null;
  participant_count: number;
  participants: string[];
  created_at: string;
  updated_at: string;
}

export interface ProcessedMessageRow {
  id: string;
  user_id: string;
  client_id: string | null;
  gmail_message_id: string;
  thread_id: string;
  direction: "inbound" | "outbound";
  sender_email: string;
  sender_domain: string;
  internal_date: string;
  reply_gap_hours: number | null;
  is_cc_only: boolean;
  created_at: string;
}

export type EvidenceValue = string | number | boolean | null | undefined;
export type SignalEvidence = Record<string, EvidenceValue>;

export interface SignalEventRow {
  id: string;
  user_id: string;
  client_id: string;
  signal_type: SignalType;
  severity: SignalSeverity;
  evidence: SignalEvidence;
  detected_at: string;
  created_at: string;
  updated_at: string;
}

export interface InvoiceRow {
  id: string;
  user_id: string;
  client_id: string;
  amount_cents: number;
  currency: string;
  issued_at: string;
  due_at: string;
  paid_at: string | null;
  source: InvoiceSource;
  external_row_ref: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScoreComponentDetail {
  signal: SignalType;
  score: number | null; // null = neutral / excluded from weighting
  weight: number;
  effectiveWeight: number;
  severity: SignalSeverity;
  summary: string;
  evidence: SignalEvidence;
}

export interface HealthScoreRow {
  id: string;
  user_id: string;
  client_id: string;
  score: number;
  rag: RagStatus;
  components: Record<SignalType, ScoreComponentDetail>;
  slipping: boolean;
  computed_at: string;
  created_at: string;
}

export interface DraftRow {
  id: string;
  user_id: string;
  client_id: string;
  kind: DraftKind;
  tone: DraftTone;
  body: string;
  signal_type: SignalType | null;
  status: DraftStatus;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRow {
  id: string;
  user_id: string | null;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
}
