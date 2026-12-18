export type FieldFormat = 'none' | 'upper' | 'title' | 'lower';

export interface OpenFieldDef {
  key: string;
  label: string;
  format: FieldFormat;
  maxLen: number;
  required: boolean;
}

export interface SettingsRow {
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

export interface MasterLayoutRow {
  id: number;
  name: string;
  file_path: string;
  detected_fields_json: string;
  created_at: string;
}

export interface PresetRow {
  id: number;
  layout_id: number;
  name: string;
  price_per_page: number;
  fixed_values_json: string;
  open_fields_json: string;
  is_online: number;
  printer_name: string | null;
  page_range: string;
  copies: number;
  updated_at: string;
}

export type TokenSource = 'qr' | 'manual' | 'excel';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type PaymentStatus = 'unpaid' | 'paid' | 'pay_later';
export type PrintStatus =
  | 'awaiting_approval'
  | 'queued'
  | 'converting'
  | 'printing'
  | 'printed'
  | 'failed'
  | 'cancelled';

export interface TokenRow {
  id: number;
  token_code: string;
  source: TokenSource;
  approval_status: ApprovalStatus;
  payment_status: PaymentStatus;
  total_amount: number;
  client_ip: string | null;
  created_at: string;
}

export interface PrintJobRow {
  id: number;
  token_id: number;
  preset_id: number;
  student_values_json: string;
  resolved_values_json: string;
  primary_identifier: string | null;
  print_status: PrintStatus;
  priority: number;
  error_message: string | null;
  printed_at: string | null;
  created_at: string;
}
