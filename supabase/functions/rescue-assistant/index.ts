import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const MAX_TOOL_ITERATIONS = 5;

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface InventoryProduct {
  id: string;
  user_id: string;
  name: string;
  brand?: string | null;
  unit: string;
  category: string;
  storage_location?: string | null;
  is_medicine?: boolean;
  min_threshold?: number;
  reminder_days?: number | null;
  reminders_enabled?: boolean;
}

interface InventoryBatch {
  id: string;
  user_id: string;
  product_id: string;
  batch_number?: string | null;
  remaining_quantity: number;
  initial_quantity: number;
  expiry_date: string;
  purchase_price?: number;
  selling_price?: number;
  created_at: string;
}

interface TransactionRow {
  product_id: string | null;
  batch_id: string | null;
  transaction_type: string;
  quantity: number;
  occurred_at: string;
}

interface ToolTraceItem {
  tool: string;
  status: 'ok' | 'error';
  summary: string;
}

interface ProposedAction {
  id: string;
  tool: 'create_reminder' | 'add_to_shopping_list';
  title: string;
  summary: string;
  params: Record<string, unknown>;
  status: 'pending';
}

interface GroqToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

type AgentMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: GroqToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_inventory',
      description: 'Retrieve the authenticated user inventory (products and active batches with quantities, expiry dates, and categories).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_expiring_products',
      description: 'List products approaching expiry sorted by urgency, separating expired items (unsafe) from unexpired items.',
      parameters: {
        type: 'object',
        properties: {
          within_days: { type: 'number', description: 'Optional horizon in days (default 14).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'analyze_waste_risk',
      description: 'Analyze which products are likely to remain unsold or unused before expiry using inventory and recorded sales/consumption transactions.',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'string', description: 'Optional product UUID to focus on.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'suggest_actions',
      description: 'Generate account-appropriate (household or business) and safety-compliant action recommendations for inventory items.',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'string', description: 'Optional product UUID to focus on.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_reminder',
      description: 'Propose setting or updating an expiry reminder for an existing product. Requires explicit user approval before writing to the database.',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'string', description: 'Exact UUID of an existing product owned by the user.' },
          reminder_days: { type: 'number', description: 'Days before expiry to remind (1 to 365).' },
          message: { type: 'string', description: 'Optional short reminder note.' },
        },
        required: ['product_id', 'reminder_days'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_to_shopping_list',
      description: 'Propose adding an item to the user shopping list. Requires explicit user approval before writing to the database.',
      parameters: {
        type: 'object',
        properties: {
          product_name: { type: 'string', description: 'Name of the product to buy.' },
          quantity: { type: 'number', description: 'Positive quantity to add.' },
          unit: { type: 'string', description: 'Optional unit (e.g. pcs, kg, l).' },
        },
        required: ['product_name', 'quantity'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_catalog_products',
      description: 'Retrieve synthetic reference catalog products (product_catalog_reference), optionally filtered by category. Clearly labeled as synthetic_demo.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Optional category filter (e.g. Dairy, Fruits).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_historical_demand',
      description: 'Retrieve historical synthetic daily demand observations (ml_demand_features_v) for a catalog product by record_id or product_name.',
      parameters: {
        type: 'object',
        properties: {
          product_query: { type: 'string', description: 'Catalog record_id (e.g. CAT0001) or product name (e.g. Milk).' },
          days: { type: 'number', description: 'Number of recent days to return (default 14, max 60).' },
        },
        required: ['product_query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_product_forecast',
      description: 'Fetch 7-day ML demand forecast for a synthetic catalog product from the configured ML_API_URL service.',
      parameters: {
        type: 'object',
        properties: {
          product_query: { type: 'string', description: 'Catalog record_id (e.g. CAT0001) or product name (e.g. Milk).' },
          horizon_days: { type: 'number', description: 'Forecast horizon in days (default 7, max 14).' },
        },
        required: ['product_query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_category_demand_summary',
      description: 'Summarize synthetic historical demand across product categories from ml_daily_demand_synthetic.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Optional specific category.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_expiry_risk_analysis',
      description: 'Analyze synthetic catalog expiry risk, stock cover, and potential overstock/discounting/redistribution priorities.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Optional category filter.' },
        },
        additionalProperties: false,
      },
    },
  },
];

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function daysBetween(todayStr: string, expiryStr: string): number {
  return Math.round(
    (new Date(`${expiryStr}T00:00:00Z`).getTime() - new Date(`${todayStr}T00:00:00Z`).getTime()) / 86400000,
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '').trim();
    if (!token) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: userData } = await supabase.auth.getUser(token);
    if (!userData?.user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const uid = userData.user.id;

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    // ---------- Mode 0: Authenticated ML API Proxy (keeps ML_API_KEY server-side) ----------
    if (body.mlProxy && typeof body.mlProxy === 'object') {
      const mlBase = Deno.env.get('ML_API_URL')?.trim();
      const mlApiKey = Deno.env.get('ML_API_KEY')?.trim();
      if (!mlBase) {
        return jsonResponse({ error: 'ML_API_URL is not configured on the Edge Function.' }, 503);
      }
      const proxy = body.mlProxy as { action?: unknown; catalogId?: unknown; horizonDays?: unknown };
      const headers: Record<string, string> = mlApiKey ? { 'X-API-Key': mlApiKey } : {};
      const base = mlBase.replace(/\/$/, '');

      try {
        if (proxy.action === 'metrics') {
          const r = await fetch(`${base}/metrics`, { headers });
          const j = await r.json().catch(() => null);
          if (!r.ok) return jsonResponse({ error: j?.detail || `ML API error (${r.status})` }, r.status);
          return jsonResponse(j);
        }
        if (proxy.action === 'forecast_product') {
          const catalogId = typeof proxy.catalogId === 'string' ? proxy.catalogId.trim() : '';
          const horizon = typeof proxy.horizonDays === 'number' && proxy.horizonDays >= 1 && proxy.horizonDays <= 14 ? Math.round(proxy.horizonDays) : 7;
          if (!catalogId) return jsonResponse({ error: 'catalogId is required.' }, 400);
          const r = await fetch(`${base}/forecast/product/${encodeURIComponent(catalogId)}?horizon_days=${horizon}`, { headers });
          const j = await r.json().catch(() => null);
          if (!r.ok) return jsonResponse({ error: j?.detail || `ML API error (${r.status})` }, r.status);
          return jsonResponse(j);
        }
        return jsonResponse({ error: 'Unsupported mlProxy action.' }, 400);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'ML API unreachable.' }, 503);
      }
    }

    // ---------- Mode 1: Execute an explicitly user-approved write action ----------
    if (body.executeAction && typeof body.executeAction === 'object') {
      const action = body.executeAction as { tool?: unknown; params?: Record<string, unknown> };
      const tool = String(action.tool ?? '');
      const params = action.params ?? {};

      if (tool === 'create_reminder') {
        const productId = typeof params.product_id === 'string' ? params.product_id.trim() : '';
        const reminderDays = Number(params.reminder_days);
        const note = typeof params.message === 'string' ? params.message.trim().slice(0, 240) : '';

        if (!productId) {
          return jsonResponse({ ok: false, error: 'Valid product_id is required.' }, 400);
        }
        if (!Number.isFinite(reminderDays) || reminderDays < 1 || reminderDays > 365) {
          return jsonResponse({ ok: false, error: 'reminder_days must be between 1 and 365.' }, 400);
        }

        const { data: ownedProduct, error: prodErr } = await supabase
          .from('products')
          .select('id, name, user_id')
          .eq('id', productId)
          .eq('user_id', uid)
          .maybeSingle();

        if (prodErr) {
          return jsonResponse({ ok: false, error: prodErr.message }, 500);
        }
        if (!ownedProduct) {
          return jsonResponse({ ok: false, error: 'Product not found or unauthorized.' }, 404);
        }

        const roundedDays = Math.round(reminderDays);
        const { data: updatedProd, error: updErr } = await supabase
          .from('products')
          .update({ reminder_days: roundedDays, reminders_enabled: true })
          .eq('id', productId)
          .eq('user_id', uid)
          .select('id, name, reminder_days, reminders_enabled')
          .single();

        if (updErr || !updatedProd) {
          return jsonResponse({ ok: false, error: updErr?.message ?? 'Failed to update product reminder.' }, 500);
        }

        if (note) {
          const { error: notifErr } = await supabase.from('notifications').insert({
            product_id: productId,
            message: `Reminder set for ${ownedProduct.name} (${roundedDays}d before expiry): ${note}`,
            type: 'info',
            priority: 'medium',
            is_read: false,
          });
          if (notifErr) {
            return jsonResponse({ ok: false, error: notifErr.message }, 500);
          }
        }

        return jsonResponse({
          ok: true,
          resultMessage: `Reminder enabled for ${ownedProduct.name} (${roundedDays} day${roundedDays === 1 ? '' : 's'} before expiry).`,
          record: updatedProd,
        });
      }

      if (tool === 'add_to_shopping_list') {
        const productName = typeof params.product_name === 'string' ? params.product_name.trim().slice(0, 120) : '';
        const quantity = Number(params.quantity);
        const unit = typeof params.unit === 'string' && params.unit.trim() ? params.unit.trim().slice(0, 24) : null;

        if (!productName) {
          return jsonResponse({ ok: false, error: 'product_name is required.' }, 400);
        }
        if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
          return jsonResponse({ ok: false, error: 'quantity must be greater than 0 and at most 10,000.' }, 400);
        }

        const { data: inserted, error: insErr } = await supabase
          .from('shopping_list')
          .insert({ product_name: productName, quantity, unit })
          .select('id, product_name, quantity, unit, is_completed')
          .single();

        if (insErr || !inserted) {
          return jsonResponse({ ok: false, error: insErr?.message ?? 'Failed to add shopping list item.' }, 500);
        }

        return jsonResponse({
          ok: true,
          resultMessage: `Added ${quantity}${unit ? ` ${unit}` : ''} of ${productName} to your shopping list.`,
          record: inserted,
        });
      }

      return jsonResponse({ ok: false, error: `Unsupported action tool: ${tool}` }, 400);
    }

    // ---------- Mode 2: Agentic Chat ----------
    const question = String(body.question ?? '').slice(0, 2000);
    const focusProductId = body.productId ? String(body.productId) : null;
    if (!question.trim()) {
      return jsonResponse({ error: 'Question is required' }, 400);
    }

    // Load caller's RLS-scoped profile + inventory
    const [
      { data: products, error: productsError },
      { data: batches, error: batchesError },
      { data: transactions, error: txError },
      { data: profile, error: profileError },
    ] = await Promise.all([
      supabase.from('products').select('*').eq('user_id', uid),
      supabase.from('batches').select('*').eq('user_id', uid),
      supabase.from('inventory_transactions').select('product_id, batch_id, transaction_type, quantity, occurred_at').eq('user_id', uid).order('occurred_at', { ascending: false }).limit(500),
      supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
    ]);
    if (productsError) throw productsError;
    if (batchesError) throw batchesError;
    if (txError) throw txError;
    if (profileError) throw profileError;

    const typedProducts = (products ?? []) as InventoryProduct[];
    const typedBatches = (batches ?? []) as InventoryBatch[];
    const typedTx = (transactions ?? []) as TransactionRow[];
    const today = new Date().toISOString().slice(0, 10);
    const accountType = profile?.account_type === 'business' ? 'business' : 'household';

    const focus = focusProductId ? typedProducts.find((p) => p.id === focusProductId) ?? null : null;

    const inventoryLines: string[] = [];
    for (const p of typedProducts) {
      const pb = typedBatches.filter((b) => b.product_id === p.id && Number(b.remaining_quantity) > 0);
      for (const b of pb) {
        const days = daysBetween(today, b.expiry_date);
        inventoryLines.push(
          `- ${p.name}${p.brand ? ` (${p.brand})` : ''}: ${b.remaining_quantity} ${p.unit}, expires ${b.expiry_date} (${days < 0 ? 'EXPIRED' : `${days} days left`}), category: ${p.category}${p.storage_location ? `, stored: ${p.storage_location}` : ''}${p.is_medicine ? ', MEDICINE' : ''}`,
        );
      }
    }

    const toolTrace: ToolTraceItem[] = [];
    const proposedActions: ProposedAction[] = [];

    const executeTool = async (name: string, rawArgs: string): Promise<{ result: unknown; trace: ToolTraceItem }> => {
      let args: Record<string, unknown> = {};
      try {
        args = rawArgs ? JSON.parse(rawArgs) : {};
      } catch {
        return {
          result: { error: 'Malformed JSON arguments for tool call.' },
          trace: { tool: name, status: 'error', summary: 'Malformed tool arguments' },
        };
      }

      if (name === 'get_inventory') {
        const items = typedProducts.map((p) => {
          const activeBatches = typedBatches
            .filter((b) => b.product_id === p.id && Number(b.remaining_quantity) > 0)
            .map((b) => ({
              batch_id: b.id,
              remaining_quantity: Number(b.remaining_quantity),
              expiry_date: b.expiry_date,
              days_left: daysBetween(today, b.expiry_date),
              is_expired: daysBetween(today, b.expiry_date) < 0,
            }));
          return {
            product_id: p.id,
            name: p.name,
            brand: p.brand,
            category: p.category,
            unit: p.unit,
            is_medicine: Boolean(p.is_medicine),
            storage_location: p.storage_location,
            total_remaining: activeBatches.reduce((s, b) => s + b.remaining_quantity, 0),
            batches: activeBatches,
          };
        }).filter((it) => it.total_remaining > 0);
        return {
          result: { count: items.length, items },
          trace: { tool: name, status: 'ok', summary: `Loaded ${items.length} active product(s)` },
        };
      }

      if (name === 'get_expiring_products') {
        const horizon = typeof args.within_days === 'number' && args.within_days > 0 ? Math.min(365, args.within_days) : 14;
        const expired: unknown[] = [];
        const expiringSoon: unknown[] = [];
        for (const p of typedProducts) {
          for (const b of typedBatches.filter((x) => x.product_id === p.id && Number(x.remaining_quantity) > 0)) {
            const days = daysBetween(today, b.expiry_date);
            const entry = {
              product_id: p.id,
              name: p.name,
              category: p.category,
              unit: p.unit,
              is_medicine: Boolean(p.is_medicine),
              remaining_quantity: Number(b.remaining_quantity),
              expiry_date: b.expiry_date,
              days_left: days,
            };
            if (days < 0) expired.push(entry);
            else if (days <= horizon) expiringSoon.push(entry);
          }
        }
        expiringSoon.sort((a, b) => (a as { days_left: number }).days_left - (b as { days_left: number }).days_left);
        return {
          result: {
            within_days: horizon,
            expired_unsafe_items: expired,
            expiring_soon_safe_items: expiringSoon,
          },
          trace: {
            tool: name,
            status: 'ok',
            summary: `Found ${expired.length} expired, ${expiringSoon.length} expiring within ${horizon}d`,
          },
        };
      }

      if (name === 'analyze_waste_risk') {
        const filterPid = typeof args.product_id === 'string' ? args.product_id : null;
        const targetProducts = filterPid ? typedProducts.filter((p) => p.id === filterPid) : typedProducts;
        if (filterPid && targetProducts.length === 0) {
          return {
            result: { error: 'Product not found in caller inventory.' },
            trace: { tool: name, status: 'error', summary: 'Invalid product_id rejected' },
          };
        }
        const analysis = targetProducts.flatMap((p) => {
          return typedBatches
            .filter((b) => b.product_id === p.id && Number(b.remaining_quantity) > 0)
            .map((b) => {
              const daysLeft = daysBetween(today, b.expiry_date);
              const movedTx = typedTx.filter(
                (t) => t.batch_id === b.id && ['sale', 'consumption', 'donation'].includes(t.transaction_type),
              );
              const recordedMovedQty = movedTx.reduce((s, t) => s + Number(t.quantity), 0);
              const batchAgeDays = Math.max(1, (Date.now() - new Date(b.created_at).getTime()) / 86400000);
              const estimatedDailyPace = recordedMovedQty / batchAgeDays;
              const estimatedDaysToDeplete = estimatedDailyPace > 0.01 ? Number(b.remaining_quantity) / estimatedDailyPace : null;
              const likelyUnsold =
                daysLeft < 0 ||
                (estimatedDaysToDeplete === null && daysLeft <= 7) ||
                (estimatedDaysToDeplete !== null && estimatedDaysToDeplete > Math.max(1, daysLeft));
              return {
                product_id: p.id,
                name: p.name,
                category: p.category,
                verified_facts: {
                  remaining_quantity: Number(b.remaining_quantity),
                  unit: p.unit,
                  expiry_date: b.expiry_date,
                  days_left: daysLeft,
                  recorded_sales_or_usage_qty: recordedMovedQty,
                },
                estimates: {
                  estimated_daily_pace: Number(estimatedDailyPace.toFixed(2)),
                  estimated_days_to_deplete: estimatedDaysToDeplete !== null ? Number(estimatedDaysToDeplete.toFixed(1)) : null,
                  estimated_waste_risk: daysLeft < 0 ? 'expired' : likelyUnsold ? 'high' : daysLeft <= 7 ? 'medium' : 'low',
                },
              };
            });
        });
        return {
          result: { account_type: accountType, analysis },
          trace: { tool: name, status: 'ok', summary: `Analyzed waste risk for ${analysis.length} batch(es)` },
        };
      }

      if (name === 'suggest_actions') {
        const filterPid = typeof args.product_id === 'string' ? args.product_id : null;
        const targetProducts = filterPid ? typedProducts.filter((p) => p.id === filterPid) : typedProducts;
        if (filterPid && targetProducts.length === 0) {
          return {
            result: { error: 'Product not found in caller inventory.' },
            trace: { tool: name, status: 'error', summary: 'Invalid product_id rejected' },
          };
        }
        const suggestions = targetProducts.flatMap((p) => {
          return typedBatches
            .filter((b) => b.product_id === p.id && Number(b.remaining_quantity) > 0)
            .map((b) => {
              const daysLeft = daysBetween(today, b.expiry_date);
              let recommended: string[];
              if (daysLeft < 0) {
                recommended = p.is_medicine
                  ? ['Quarantine immediately', 'Use pharmacy take-back / safe disposal ONLY', 'Do NOT use, sell, discount, or repurpose']
                  : ['Exclude from sale/consumption/donation', 'Record as wastage in ExpireSmart', 'Dispose or compost packaging/organics safely'];
              } else if (p.is_medicine) {
                recommended = ['Keep stored per label', 'Rotate earliest-expiring packs first (FEFO)', 'Never discount or repurpose expired medicines'];
              } else if (accountType === 'business') {
                recommended = daysLeft <= 3
                  ? ['Promote or apply a clearance discount', 'Prioritize FEFO shelf rotation', 'List eligible food on Surplus Rescue Network if safe']
                  : ['Monitor sales velocity', 'Bundle with complementary items'];
              } else {
                recommended = daysLeft <= 3
                  ? ['Prioritize in next meal or daily use', 'Freeze/preserve if suitable', 'Set a reminder if needed']
                  : ['Store properly to maximize freshness', 'Plan upcoming meals around it'];
              }
              return {
                product_id: p.id,
                name: p.name,
                days_left: daysLeft,
                is_expired: daysLeft < 0,
                is_medicine: Boolean(p.is_medicine),
                recommended_actions: recommended,
              };
            });
        });
        return {
          result: { account_type: accountType, suggestions },
          trace: { tool: name, status: 'ok', summary: `Prepared ${suggestions.length} action recommendation(s)` },
        };
      }

      if (name === 'create_reminder') {
        const productId = typeof args.product_id === 'string' ? args.product_id.trim() : '';
        const reminderDays = Number(args.reminder_days);
        const note = typeof args.message === 'string' ? args.message.trim().slice(0, 240) : '';
        const product = typedProducts.find((p) => p.id === productId);
        if (!product) {
          return {
            result: { error: 'Invalid product_id: product does not exist in your inventory.' },
            trace: { tool: name, status: 'error', summary: 'Rejected invalid product_id' },
          };
        }
        if (!Number.isFinite(reminderDays) || reminderDays < 1 || reminderDays > 365) {
          return {
            result: { error: 'reminder_days must be between 1 and 365.' },
            trace: { tool: name, status: 'error', summary: 'Invalid reminder_days' },
          };
        }
        const rounded = Math.round(reminderDays);
        const proposal: ProposedAction = {
          id: crypto.randomUUID(),
          tool: 'create_reminder',
          title: `Set reminder for ${product.name}`,
          summary: `Remind ${rounded} day${rounded === 1 ? '' : 's'} before expiry${note ? ` (${note})` : ''}`,
          params: { product_id: product.id, reminder_days: rounded, ...(note ? { message: note } : {}) },
          status: 'pending',
        };
        proposedActions.push(proposal);
        return {
          result: { status: 'pending_user_approval', proposal },
          trace: { tool: name, status: 'ok', summary: `Proposed reminder for ${product.name} (awaiting approval)` },
        };
      }

      if (name === 'add_to_shopping_list') {
        const productName = typeof args.product_name === 'string' ? args.product_name.trim().slice(0, 120) : '';
        const quantity = Number(args.quantity);
        const unit = typeof args.unit === 'string' && args.unit.trim() ? args.unit.trim().slice(0, 24) : undefined;
        if (!productName || !Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
          return {
            result: { error: 'Valid product_name and positive quantity (<= 10000) are required.' },
            trace: { tool: name, status: 'error', summary: 'Invalid shopping list parameters' },
          };
        }
        const proposal: ProposedAction = {
          id: crypto.randomUUID(),
          tool: 'add_to_shopping_list',
          title: `Add ${productName} to shopping list`,
          summary: `Add ${quantity}${unit ? ` ${unit}` : ''} of ${productName}`,
          params: { product_name: productName, quantity, ...(unit ? { unit } : {}) },
          status: 'pending',
        };
        proposedActions.push(proposal);
        return {
          result: { status: 'pending_user_approval', proposal },
          trace: { tool: name, status: 'ok', summary: `Proposed shopping list addition for ${productName} (awaiting approval)` },
        };
      }

      if (name === 'get_catalog_products') {
        const catFilter = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : null;
        let query = supabase.from('product_catalog_reference').select('record_id, category, product_name, unit, illustrative_shelf_life_days, illustrative_average_daily_sales, illustrative_stock_quantity, illustrative_days_until_expiry, data_type').order('record_id');
        if (catFilter) query = query.ilike('category', catFilter);
        const { data, error } = await query;
        if (error) return { result: { error: error.message }, trace: { tool: name, status: 'error', summary: error.message } };
        return {
          result: { data_type: 'synthetic_demo', count: (data ?? []).length, products: data ?? [] },
          trace: { tool: name, status: 'ok', summary: `Loaded ${(data ?? []).length} catalog product(s)` },
        };
      }

      if (name === 'get_historical_demand') {
        const q = typeof args.product_query === 'string' ? args.product_query.trim() : '';
        const days = typeof args.days === 'number' && args.days > 0 ? Math.min(60, Math.round(args.days)) : 14;
        if (!q) return { result: { error: 'product_query is required' }, trace: { tool: name, status: 'error', summary: 'Missing product_query' } };

        const { data: catMatch, error: catErr } = await supabase
          .from('product_catalog_reference')
          .select('record_id, product_name, category, unit')
          .or(`record_id.ilike.${q},product_name.ilike.%${q}%`)
          .limit(1)
          .maybeSingle();
        if (catErr) return { result: { error: catErr.message }, trace: { tool: name, status: 'error', summary: catErr.message } };
        if (!catMatch) return { result: { error: `No catalog product matching "${q}"` }, trace: { tool: name, status: 'error', summary: 'Catalog product not found' } };

        const { data: hist, error: histErr } = await supabase
          .from('ml_demand_features_v')
          .select('observation_date, units_sold_synthetic, opening_stock_synthetic, days_until_expiry_synthetic, stock_cover_days')
          .eq('catalog_record_id', catMatch.record_id)
          .order('observation_date', { ascending: false })
          .limit(days);
        if (histErr) return { result: { error: histErr.message }, trace: { tool: name, status: 'error', summary: histErr.message } };
        const rows = (hist ?? []).reverse();
        const avg = rows.length > 0 ? Number((rows.reduce((s, r) => s + Number(r.units_sold_synthetic), 0) / rows.length).toFixed(2)) : 0;
        return {
          result: { data_type: 'synthetic_demo', product: catMatch, days: rows.length, average_daily_sales: avg, observations: rows },
          trace: { tool: name, status: 'ok', summary: `Loaded ${rows.length}d demand for ${catMatch.product_name}` },
        };
      }

      if (name === 'get_product_forecast') {
        const q = typeof args.product_query === 'string' ? args.product_query.trim() : '';
        const horizon = typeof args.horizon_days === 'number' && args.horizon_days > 0 ? Math.min(14, Math.round(args.horizon_days)) : 7;
        if (!q) return { result: { error: 'product_query is required' }, trace: { tool: name, status: 'error', summary: 'Missing product_query' } };

        const { data: catMatch, error: catErr } = await supabase
          .from('product_catalog_reference')
          .select('record_id, product_name')
          .or(`record_id.ilike.${q},product_name.ilike.%${q}%`)
          .limit(1)
          .maybeSingle();
        if (catErr) return { result: { error: catErr.message }, trace: { tool: name, status: 'error', summary: catErr.message } };
        if (!catMatch) return { result: { error: `No catalog product matching "${q}"` }, trace: { tool: name, status: 'error', summary: 'Catalog product not found' } };

        const mlBase = Deno.env.get('ML_API_URL')?.trim();
        if (!mlBase) {
          return {
            result: { status: 'unavailable', reason: 'ML_API_URL secret is not configured in Supabase Edge Functions.' },
            trace: { tool: name, status: 'error', summary: 'ML_API_URL not configured' },
          };
        }
        const mlApiKey = Deno.env.get('ML_API_KEY')?.trim();
        try {
          const res = await fetch(`${mlBase.replace(/\/$/, '')}/forecast/product/${encodeURIComponent(catMatch.record_id)}?horizon_days=${horizon}`, {
            headers: mlApiKey ? { 'X-API-Key': mlApiKey } : {},
          });
          if (!res.ok) {
            return { result: { status: 'unavailable', reason: `ML API returned HTTP ${res.status}` }, trace: { tool: name, status: 'error', summary: `ML API HTTP ${res.status}` } };
          }
          const fc = await res.json();
          return {
            result: fc,
            trace: { tool: name, status: 'ok', summary: `7d forecast for ${catMatch.product_name}` },
          };
        } catch (err) {
          return {
            result: { status: 'unavailable', reason: err instanceof Error ? err.message : 'ML API unreachable' },
            trace: { tool: name, status: 'error', summary: 'ML API unreachable' },
          };
        }
      }

      if (name === 'get_category_demand_summary') {
        const catFilter = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : null;
        let query = supabase.from('ml_daily_demand_synthetic').select('category, units_sold_synthetic').limit(2000);
        if (catFilter) query = query.ilike('category', catFilter);
        const { data, error } = await query;
        if (error) return { result: { error: error.message }, trace: { tool: name, status: 'error', summary: error.message } };
        const totals: Record<string, { total: number; count: number }> = {};
        for (const r of data ?? []) {
          if (!totals[r.category]) totals[r.category] = { total: 0, count: 0 };
          totals[r.category].total += Number(r.units_sold_synthetic);
          totals[r.category].count += 1;
        }
        const summary = Object.entries(totals)
          .map(([category, v]) => ({
            category,
            total_units_sold_synthetic: Number(v.total.toFixed(1)),
            avg_per_observation: Number((v.total / v.count).toFixed(2)),
            observations: v.count,
          }))
          .sort((a, b) => b.total_units_sold_synthetic - a.total_units_sold_synthetic);
        return {
          result: { data_type: 'synthetic_demo', categories: summary },
          trace: { tool: name, status: 'ok', summary: `Summarized ${summary.length} category(ies)` },
        };
      }

      if (name === 'get_expiry_risk_analysis') {
        const catFilter = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : null;
        let query = supabase.from('product_catalog_reference').select('*').order('record_id');
        if (catFilter) query = query.ilike('category', catFilter);
        const { data, error } = await query;
        if (error) return { result: { error: error.message }, trace: { tool: name, status: 'error', summary: error.message } };
        const analyzed = (data ?? []).map((c: Record<string, unknown>) => {
          const sales = Number(c.illustrative_average_daily_sales) || 0;
          const stock = Number(c.illustrative_stock_quantity) || 0;
          const daysLeft = Number(c.illustrative_days_until_expiry ?? c.illustrative_shelf_life_days ?? 0);
          const cover = sales > 0 ? Number((stock / sales).toFixed(1)) : 999;
          const excess = Math.max(0, Number((stock - sales * Math.max(0, daysLeft)).toFixed(1)));
          const risk = daysLeft <= 2 || excess >= sales * 2 ? 'HIGH' : daysLeft <= 5 || cover > daysLeft ? 'MEDIUM' : 'LOW';
          return {
            record_id: c.record_id,
            product_name: c.product_name,
            category: c.category,
            illustrative_stock_quantity: stock,
            illustrative_average_daily_sales: sales,
            illustrative_days_until_expiry: daysLeft,
            estimated_stock_cover_days: cover,
            estimated_excess_units: excess,
            risk_level: risk,
          };
        });
        return {
          result: { data_type: 'synthetic_demo', items: analyzed },
          trace: { tool: name, status: 'ok', summary: `Analyzed expiry risk for ${analyzed.length} catalog item(s)` },
        };
      }

      return {
        result: { error: `Unknown tool: ${name}` },
        trace: { tool: name, status: 'error', summary: `Unknown tool ${name}` },
      };
    };

    const accountContext = accountType === 'business'
      ? `The user is a BUSINESS account${profile?.business_category ? ` (${profile.business_category})` : ''}.`
      : `The user is a HOUSEHOLD account.`;

    const safetyRules = `SAFETY & AGENT RULES (must always follow):
- Use tools to inspect inventory, expiring products, waste risk, and actions before answering.
- Never invent product IDs, product names, quantities, or expiry dates.
- Clearly distinguish verified facts (quantities, expiry dates, recorded transactions) from estimates (predicted waste risk, days to deplete).
- Never recommend consuming, selling, or donating expired or unsafe food.
- Never recommend using, selling, discounting, or repurposing expired medicines (pharmacy take-back / safe disposal only).
- Write tools (create_reminder, add_to_shopping_list) ONLY stage proposals for explicit user approval — never claim they have already been saved to the database.`;

    const llmKey = Deno.env.get('GROQ_API_KEY');
    const model = Deno.env.get('GROQ_MODEL') ?? 'openai/gpt-oss-20b';
    let llmAnswer: string | null = null;

    if (llmKey) {
      try {
        const sys = `You are "Rescue My Stock", an agentic AI assistant inside ExpireSmart.
${accountContext}
${focus ? `The user is currently focused on product "${focus.name}" (product_id: ${focus.id}).` : ''}
${safetyRules}

Respond concisely and concretely with short sections or bullets. If you proposed write actions (create_reminder or add_to_shopping_list), tell the user to approve or reject them below.`;

        const historyMsgs: AgentMessage[] = (Array.isArray(body.history) ? body.history : [])
          .filter((message): message is ChatMessage =>
            message !== null &&
            typeof message === 'object' &&
            ['user', 'assistant'].includes(String((message as { role?: unknown }).role)) &&
            typeof (message as { content?: unknown }).content === 'string',
          )
          .slice(-8)
          .map((message) => ({ role: message.role, content: message.content.slice(0, 2000) }));

        const conversation: AgentMessage[] = [
          { role: 'system', content: sys },
          ...historyMsgs,
          { role: 'user', content: question },
        ];

        for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
          const isLastIter = iter === MAX_TOOL_ITERATIONS - 1;
          const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${llmKey}` },
            body: JSON.stringify({
              model,
              messages: conversation,
              ...(isLastIter ? {} : { tools: AGENT_TOOLS, tool_choice: 'auto' }),
              temperature: 0.4,
              max_tokens: 900,
            }),
          });

          if (!res.ok) {
            console.error(`Groq request failed with status ${res.status}; using rules fallback.`);
            break;
          }

          const json = await res.json() as {
            choices?: Array<{
              message?: {
                content?: string | null;
                tool_calls?: GroqToolCall[];
              };
            }>;
          };
          const msg = json?.choices?.[0]?.message;
          if (!msg) break;

          const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
          if (toolCalls.length === 0) {
            if (typeof msg.content === 'string' && msg.content.trim()) {
              llmAnswer = msg.content.trim();
            }
            break;
          }

          conversation.push({ role: 'assistant', content: msg.content ?? null, tool_calls: toolCalls });

          for (const tc of toolCalls) {
            const { result, trace } = await executeTool(tc.function?.name ?? '', tc.function?.arguments ?? '{}');
            toolTrace.push(trace);
            conversation.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: JSON.stringify(result),
            });
          }
        }
      } catch (error) {
        console.error('Groq agent loop failed; using rules fallback.', error);
      }
    }

    const answer = llmAnswer ?? buildRuleBasedAnswer({
      question,
      inventoryLines,
      focus,
      accountType,
    });
    const source = llmAnswer ? 'llm' : 'rules';

    return jsonResponse({
      answer,
      source,
      usedInventory: inventoryLines.length > 0,
      toolTrace,
      proposedActions,
    });
  } catch (error) {
    console.error('Rescue assistant request failed.', error);
    return jsonResponse({ error: 'Something went wrong. Please try again.' }, 500);
  }
});

// ---------- deterministic fallback assistant ----------

function buildRuleBasedAnswer(ctx: {
  question: string;
  inventoryLines: string[];
  focus: InventoryProduct | null;
  accountType: string;
}): string {
  const q = ctx.question.toLowerCase();
  const isBusiness = ctx.accountType === 'business';

  const items = ctx.inventoryLines.map((line) => {
    const m = line.match(/^- (.+?): ([\d.]+) (.+?), expires (.+?) \((.+?)\)/);
    if (!m) return null;
    const days = line.includes('EXPIRED') ? -1 : parseInt(line.match(/\((\d+) days? left\)/)?.[1] ?? '999', 10);
    return {
      name: m[1],
      qty: m[2],
      unit: m[3],
      expiry: m[4],
      days: Number.isNaN(days) ? 999 : days,
      medicine: line.includes('MEDICINE'),
      category: line.match(/category: ([^,]+)/)?.[1] ?? 'Other',
    };
  }).filter(Boolean) as { name: string; qty: string; unit: string; expiry: string; days: number; medicine: boolean; category: string }[];

  if (items.length === 0) {
    return 'Your inventory is currently empty. Add products with their expiry dates first, then ask me how to use them before they expire.';
  }

  if (q.includes('first') || q.includes('prioritize') || q.includes('priority')) {
    const sorted = [...items].sort((a, b) => a.days - b.days);
    const top = sorted.slice(0, 5);
    return `Based on expiry urgency, use these first:\n\n${top
      .map((it, i) => `${i + 1}. **${it.name}** — ${it.qty} ${it.unit}, expires ${it.expiry} (${it.days < 0 ? 'already expired' : `${it.days} day${it.days === 1 ? '' : 's'} left`})`)
      .join('\n')}\n\nPlan your next meals or actions around these items before touching anything with a longer shelf life.${top.some((t) => t.days < 0) ? '\n\nNote: items already expired should be recorded as wastage and disposed of safely — they are not safe to consume.' : ''}`;
  }

  const focusName = ctx.focus?.name?.toLowerCase();
  const matched = items.find((it) => focusName && it.name.toLowerCase().includes(focusName))
    ?? items.find((it) => q.split(/\s+/).some((w) => w.length > 3 && it.name.toLowerCase().includes(w)));
  const target = matched ?? items.sort((a, b) => a.days - b.days)[0];

  if (target && target.days < 0) {
    if (target.medicine) {
      return `**${target.name}** has expired. Do not use, sell, discount, or repurpose expired medicines. Take them to a pharmacy take-back program or follow local safe disposal guidelines.`;
    }
    return `**${target.name}** has expired (${target.expiry}). It is not safe to consume, cook with, sell, or donate. Please record it as wastage in ExpireSmart and dispose of it safely.`;
  }

  const advice = getCategoryAdvice(target.category, isBusiness);
  const urgency = target.days <= 1
    ? `This expires ${target.days === 0 ? 'today' : 'tomorrow'} — act now.`
    : target.days <= 3
      ? `You have about ${target.days} days left — plan to use it soon.`
      : `You have about ${target.days} days left.`;

  return `Here are practical options for **${target.name}** (${target.qty} ${target.unit}, expires ${target.expiry}). ${urgency}\n\n${advice}\n\n_Note: this is a rule-based suggestion. Connect GROQ_API_KEY in Supabase Secrets for agentic LLM recommendations._`;
}

function getCategoryAdvice(category: string, isBusiness: boolean): string {
  const biz = isBusiness ? `\n\n**Business idea:** consider a bundle or promotion featuring this item with complementary products, and prioritize FEFO shelf rotation.` : '';
  switch (category.toLowerCase()) {
    case 'dairy':
      return `**Ways to use it:** smoothies, pancakes, baked dishes, creamy sauces, or cooking grains.\n**Preserve it:** many dairy items freeze well (milk up to 3 months; grate hard cheese before freezing).${biz}`;
    case 'fruits':
      return `**Ways to use it:** eat fresh, blend into smoothies, bake into muffins or crumbles, or freeze for later.\n**Preserve it:** overripe fruit is ideal for baking or freezing.${biz}`;
    case 'vegetables':
      return `**Ways to use it:** soups, stir-fries, roasted tray bakes, frittatas, or sauces.\n**Preserve it:** blanch and freeze, pickle, or roast.${biz}`;
    case 'medicines':
      return `Keep stored per label conditions and rotate earliest-expiring packs first. Expired medicines must NOT be used, sold, discounted, or repurposed.${biz}`;
    default:
      return `**Ways to use it:** plan a meal around it, pair it with items expiring around the same time, or portion and freeze what you cannot use in time.${biz}`;
  }
}
