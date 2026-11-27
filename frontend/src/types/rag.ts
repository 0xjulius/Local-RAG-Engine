export interface DocumentItem {
  id: string;
  doc_id?: string;
  name: string;
  status: "queued" | "processing" | "ready" | "failed";
  pages?: number;
  error?: string;
  suggestions?: string[];
  suggestions_status?: "pending" | "ready" | "failed";
}

export interface SourceCitation {
  n: number;
  doc_id?: string;
  source: string;
  page?: string | number;
  score: number;
  snippet: string;
  image_url?: string | null;
}

export interface Message {
  id: string;
  sender: "user" | "assistant";
  text: string;
  sources?: SourceCitation[];
  followups?: string[];
  isStreaming?: boolean;
  retrieval_ms?: number;
  answer_ms?: number | null;
  total_ms?: number;
}

export interface SearchLog {
  id: string;
  ts: number;
  question: string;
  retrieved: number;
  scores: number[];
  retrieval_ms: number;
  answer_ms?: number | null;
  total_ms?: number | null;
  answer?: string;
  sources?: SourceCitation[];
  error?: string | null;
  conversation_id?: string | null;
}

export interface HealthStatus {
  llm: string;
  embeddings: string;
  llm_base_url: string;
  docs: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  message_count: number;
  doc_count: number;
  doc_names: string[];
  pinned?: boolean;
  archived?: boolean;
}

export type Override = {
  title?: string;
  pinned?: boolean;
  archived?: boolean;
};