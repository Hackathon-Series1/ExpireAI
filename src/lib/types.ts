export type AccountType = 'business' | 'household';

export interface Profile {
  id: string;
  full_name: string;
  account_type: AccountType;
  business_name: string | null;
  business_category: string | null;
  business_location: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  user_id: string;
  name: string;
  barcode: string | null;
  category: string;
  brand: string | null;
  unit: string;
  storage_location: string | null;
  purchase_date: string | null;
  min_threshold: number;
  is_medicine: boolean;
  opened_at: string | null;
  open_shelf_life_days: number | null;
  open_shelf_life_source: string | null;
  storage_instructions: string | null;
  reminder_days: number | null;
  reminders_enabled: boolean;
  created_at: string;
}

export interface Batch {
  id: string;
  user_id: string;
  product_id: string;
  batch_number: string | null;
  manufacturing_date: string | null;
  expiry_date: string;
  initial_quantity: number;
  remaining_quantity: number;
  purchase_price: number;
  selling_price: number;
  min_threshold: number;
  created_at: string;
}

export interface InventoryTransaction {
  id: string;
  user_id: string;
  product_id: string | null;
  batch_id: string | null;
  transaction_type: 'initial' | 'sale' | 'consumption' | 'waste' | 'adjustment' | 'donation' | 'restock';
  quantity: number;
  reason: string | null;
  unit_cost: number;
  unit_price: number;
  revenue: number;
  occurred_at: string;
}

export interface Sale {
  id: string;
  user_id: string;
  product_id: string | null;
  batch_id: string | null;
  quantity: number;
  unit_price: number;
  revenue: number;
  created_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  message: string;
  type: 'expiry' | 'low_stock' | 'risk' | 'expired' | 'info';
  priority: 'low' | 'medium' | 'high' | 'critical';
  is_read: boolean;
  product_id: string | null;
  created_at: string;
}

export interface ShoppingListItem {
  id: string;
  user_id: string;
  product_name: string;
  quantity: number;
  unit: string | null;
  is_completed: boolean;
  created_at: string;
}

export interface AgentToolTrace {
  tool: string;
  status: 'ok' | 'error';
  summary: string;
}

export interface ProposedAgentAction {
  id: string;
  tool: 'create_reminder' | 'add_to_shopping_list';
  title: string;
  summary: string;
  params: Record<string, unknown>;
  status: 'pending' | 'rejected' | 'executed' | 'failed';
  resultMessage?: string;
  errorMessage?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  source?: 'llm' | 'rules';
  toolTrace?: AgentToolTrace[];
  proposedActions?: ProposedAgentAction[];
  created_at?: string;
}

export interface AIConversation {
  id: string;
  user_id: string;
  messages: ChatMessage[];
  product_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DiscountRecommendation {
  id: string;
  user_id: string;
  batch_id: string;
  suggested_discount_percent: number;
  reason: string;
  suggested_price: number;
  status: 'pending' | 'approved' | 'rejected' | 'modified';
  created_at: string;
}

export interface ReminderDefaults {
  id: string;
  user_id: string;
  default_days: number;
  category_days: Record<string, number>;
}

export interface ReminderEvent {
  id: string;
  user_id: string;
  product_id: string;
  deadline_kind: 'expiry' | 'opened';
  due_date: string;
  status: 'shown' | 'dismissed' | 'snoozed' | 'resolved';
  snooze_until: string | null;
  shown_at: string;
}

export interface ProfileWithProduct extends Product {
  batches: Batch[];
}

export const CATEGORIES = [
  'Dairy', 'Fruits', 'Vegetables', 'Grains', 'Packaged foods', 'Beverages',
  'Personal care', 'Medicines', 'Cleaning products', 'Other',
] as const;

export const BUSINESS_CATEGORIES = [
  'Supermarket', 'Grocery store', 'Pharmacy', 'Bakery', 'Restaurant', 'Other',
] as const;

export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'pack', 'dozen', 'box', 'bottle'] as const;

export const STORAGE_LOCATIONS = ['Fridge', 'Freezer', 'Pantry', 'Bathroom cabinet', 'Kitchen counter', 'Storage room'] as const;
