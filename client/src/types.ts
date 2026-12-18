export type FieldFormat = 'none' | 'upper' | 'title' | 'lower';

export interface OpenFieldDef {
  key: string;
  label: string;
  format: FieldFormat;
  maxLen: number;
  required: boolean;
}

export interface MasterLayout {
  id: number;
  name: string;
  file_path: string;
  detected_fields: string[];
  suggested_labels: Record<string, string>;
  preset_count: number;
  created_at: string;
}

export interface Preset {
  id: number;
  layout_id: number;
  layout_name: string;
  detected_fields: string[];
  name: string;
  price_per_page: number;
  fixed_values: Record<string, string>;
  open_fields: OpenFieldDef[];
  is_online: boolean;
  printer_name: string | null;
  page_range: string;
  copies: number;
  updated_at: string;
  queued_count: number;
}

export interface PublicPreset {
  id: number;
  name: string;
  price_per_page: number;
  open_fields: OpenFieldDef[];
}

export interface Settings {
  id: number;
  shop_name: string;
  subdomain_url: string;
  accepting_qr_orders: number;
  require_wall_pin: number;
  wall_pin: string;
  default_printer: string | null;
  libreoffice_path: string;
  tunnel_name: string;
  tunnel_config_path: string;
}

export interface SystemDiagnostics {
  platform: string;
  is_windows: boolean;
  sumatra_available: boolean;
  sumatra_path: string;
  libreoffice_available: boolean;
  libreoffice_path: string;
}

export interface TunnelStatus {
  state: 'stopped' | 'starting' | 'running' | 'error';
  running: boolean;
  subdomain_url: string;
  tunnel_name: string;
  last_error: string | null;
  started_at: number | null;
  logs: string[];
  binary_path: string;
}

export interface EngineState {
  isPaused: boolean;
  isProcessing: boolean;
  activeBatchPresetId: number | null;
  activeBatchTotal: number;
  activeBatchDone: number;
  currentJobId: number | null;
  currentTokenCode: string | null;
  currentPresetName: string | null;
  lastError: string | null;
}

export interface PrinterInfo {
  name: string;
  isDefault: boolean;
  status: string;
  driverName?: string;
}

export interface IncomingJob {
  id: number;
  preset_id: number;
  preset_name: string;
  price_per_page: number;
  open_fields: OpenFieldDef[];
  student_values: Record<string, string>;
  primary_identifier: string | null;
  print_status: string;
  is_duplicate: boolean;
  created_at: string;
}

export interface IncomingToken {
  id: number;
  token_code: string;
  source: string;
  approval_status: string;
  payment_status: string;
  total_amount: number;
  client_ip: string | null;
  created_at: string;
  jobs: IncomingJob[];
}

export interface QueueJob {
  id: number;
  token_id: number;
  token_code: string;
  source: string;
  payment_status: string;
  student_values: Record<string, string>;
  primary_identifier: string | null;
  print_status: string;
  priority: number;
  error_message: string | null;
  created_at: string;
}

export interface QueueGroup {
  preset_id: number;
  preset_name: string;
  price_per_page: number;
  printer_name: string | null;
  page_range: string;
  copies: number;
  open_fields: OpenFieldDef[];
  jobs: QueueJob[];
}

export interface HistoryItem {
  id: number;
  token_id: number;
  token_code: string;
  source: string;
  approval_status: string;
  payment_status: string;
  preset_id: number;
  preset_name: string;
  price_per_page: number;
  student_values: Record<string, string>;
  primary_identifier: string | null;
  print_status: string;
  error_message: string | null;
  printed_at: string | null;
  created_at: string;
}

export interface HistorySummary {
  today_cash: number;
  today_udhaar: number;
  today_printed_count: number;
  today_jobs_count: number;
  total_pending_udhaar: number;
}
