export interface User {
  id: number;
  username: string;
  email: string;
  name: string;
  role: 'admin' | 'operator'; // Temporary compatibility field; never an access decision.
  role_id: number;
  is_active?: boolean;
  role_active?: boolean;
  role_name: string;
  permissions: string[];
  menus: { key: string; label: string; route: string; parent_key?: string | null }[];
  landing_route: string;
  workstation_bound: boolean;
  requires_employee_id: boolean;
  employee_id?: string;
  plant?: 'KIIC' | 'GIIC' | 'CUSTOMER' | string;
  customer_working_area_id?: number | null;
  customer_working_area_name?: string | null;
  assigned_computer_code?: string;
  manageable?: boolean;
  mfa_enabled: boolean;
  must_change_password?: boolean;
  created_at: string;
}

export interface Computer {
  computer_code: string;
  name: string;
  location?: string;
  plant?: 'KIIC' | 'GIIC' | string;
  ip_address?: string;
  is_active: boolean;
  last_seen_at?: string;
  created_at?: string;
  total_scans?: number;
  today_scans?: number;
}

export interface BarcodeFolder {
  id: number;
  barcode: string;
  plant?: 'KIIC' | 'GIIC' | string;
  part_name?: string;
  description?: string;
  folder_path?: string;
  created_at: string;
  updated_at: string;
  videos_count: number;
  total_size_bytes: number;
}

export interface FolderVideo {
  id: number;
  folder_id: number;
  barcode: string;
  filename: string;
  original_name: string;
  file_size: number;
  mime_type: string;
  media_type: 'video' | 'image';
  display_duration_seconds: number;
  sort_order: number;
  stream_url: string;
  created_at: string;
}

export interface ScanLog {
  id: number;
  computer_code: string;
  computer_name: string;
  plant?: 'KIIC' | 'GIIC' | string;
  barcode: string;
  status: 'MATCH' | 'NOT_FOUND';
  videos_count: number;
  ip_address?: string;
  created_at: string;
  part_name?: string;
  folder_id?: number;
}

export interface PlantDashboardSummary {
  total_scans: number;
  today_scans: number;
  match_scans: number;
  total_folders: number;
  total_videos: number;
  total_computers: number;
  active_computers: number;
}

export interface DashboardStats {
  plant?: 'ALL' | 'KIIC' | 'GIIC';
  scans: {
    total_scans: number;
    today_scans: number;
    match_scans: number;
    not_found_scans: number;
    today_match_scans: number;
    match_rate: string;
  };
  inventory: {
    total_folders: number;
    total_videos: number;
    total_storage_bytes: number;
  };
  stations: {
    total_computers: number;
    active_computers: number;
  };
  computer_breakdown: Array<{
    computer_name: string;
    computer_code: string;
    plant?: 'KIIC' | 'GIIC' | string;
    scan_count: number;
    match_count: number;
    today_count: number;
  }>;
  recent_scans: ScanLog[];
  plant_summary?: Record<'KIIC' | 'GIIC', PlantDashboardSummary>;
}
