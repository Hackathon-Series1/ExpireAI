import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface InventoryProduct {
  id: string;
  name: string;
  brand?: string | null;
  unit: string;
  category: string;
  storage_location?: string | null;
  is_medicine?: boolean;
}

interface InventoryBatch {
  product_id: string;
  remaining_quantity: number;
  expiry_date: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace('Bearer ', '');
    if (!token) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: userData } = await supabase.auth.getUser(token);
    if (!userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const uid = userData.user.id;

    const body = await req.json();
    const question = String(body.question ?? '').slice(0, 2000);
    const focusProductId = body.productId ? String(body.productId) : null;
    if (!question.trim()) {
      return new Response(JSON.stringify({ error: 'Question is required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Load the caller's own inventory (RLS-scoped via the user's token)
    const [{ data: products, error: productsError }, { data: batches, error: batchesError }, { data: profile, error: profileError }] =
      await Promise.all([
        supabase.from('products').select('*').eq('user_id', uid),
        supabase.from('batches').select('*').eq('user_id', uid),
        supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
      ]);
    if (productsError) throw productsError;
    if (batchesError) throw batchesError;
    if (profileError) throw profileError;

    const today = new Date().toISOString().slice(0, 10);
    const inventoryLines: string[] = [];
    const focus = focusProductId
      ? (products as InventoryProduct[] | null)?.find((p) => p.id === focusProductId) ?? null
      : null;
    for (const p of products ?? []) {
      const pb = (batches as InventoryBatch[] | null)?.filter((b) => b.product_id === p.id && b.remaining_quantity > 0) ?? [];
      if (pb.length === 0) continue;
      for (const b of pb) {
        const days = Math.round((new Date(b.expiry_date + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 86400000);
        inventoryLines.push(
          `- ${p.name}${p.brand ? ` (${p.brand})` : ''}: ${b.remaining_quantity} ${p.unit}, expires ${b.expiry_date} (${days < 0 ? 'EXPIRED' : `${days} days left`}), category: ${p.category}${p.storage_location ? `, stored: ${p.storage_location}` : ''}${p.is_medicine ? ', MEDICINE' : ''}`,
        );
      }
    }
    const inventoryBlock = inventoryLines.length > 0 ? inventoryLines.join('\n') : '- Inventory is currently empty.';

    const accountContext = profile?.account_type === 'business'
      ? `The user is a BUSINESS account${profile.business_category ? ` (${profile.business_category})` : ''}. Business-specific assistance may include menu/preparation planning, bundles, promotions, stock rotation, and surplus donation guidance. Never recommend selling expired or unsafe products. For pharmacies: stock management and rotation ONLY — never recommend selling, discounting, consuming, or repurposing expired medicines.`
      : `The user is a HOUSEHOLD account. Help with everyday uses, food preparation, storage guidance, meal planning, and safe disposal. Never recommend consuming expired or spoiled food.`;

    const safetyRules = `SAFETY RULES (must always follow):
- Never recommend consuming expired, spoiled, contaminated, or improperly stored food. Cooking does NOT make spoiled food safe.
- For expired medicines: recommend pharmacy take-back / safe disposal only. Never recommend alternative medical uses, consumption, discounting, or repurposing.
- For expired products: recommend appropriate disposal or recycling, clearly marked as unsafe to consume or sell.
- Respect product-specific storage guidance (e.g. refrigerated items).
- Do not invent products the user does not own. If additional ingredients are needed, clearly mark them as "additional ingredients required".
- Distinguish between the user's inventory items and any additional purchases.`;

    const llmKey = Deno.env.get('OPENAI_API_KEY');
    const model = Deno.env.get('OPENAI_MODEL') ?? 'gpt-4o-mini';
    let llmAnswer: string | null = null;
    if (llmKey) {
      try {
        const sys = `You are "Rescue My Stock", an AI assistant inside the ExpireSmart app. Tagline: "Don't waste it. Discover what you can do with it."
You help users discover practical, safe ways to use, manage, preserve, or appropriately dispose of products before they become waste.
You are NOT limited to recipes: give practical everyday uses, storage and preservation guidance, combinations, meal planning, business stock actions, and safe disposal advice. Only give detailed recipes when the user explicitly asks for recipes or a recipe is clearly the right answer.
${accountContext}

The user's current inventory (only these items are owned by the user):
${inventoryBlock}

${safetyRules}

Respond helpfully, concisely, and concretely. Use short sections or bullet lists where helpful. Reference actual quantities and expiry dates from the inventory.`;

        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${llmKey}` },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: sys },
              ...(Array.isArray(body.history) ? body.history : [])
                .filter((message): message is ChatMessage =>
                  message !== null &&
                  typeof message === 'object' &&
                  ['user', 'assistant'].includes(message.role) &&
                  typeof message.content === 'string',
                )
                .slice(-8)
                .map((message) => ({ role: message.role, content: message.content.slice(0, 2000) })),
              { role: 'user', content: question },
            ],
            temperature: 0.6,
            max_tokens: 800,
          }),
        });
        if (res.ok) {
          const json = await res.json() as {
            choices?: Array<{ message?: { content?: unknown } }>;
          };
          const content = json?.choices?.[0]?.message?.content;
          if (typeof content === 'string' && content.trim()) {
            llmAnswer = content.trim();
          }
        } else {
          console.error(`OpenAI request failed with status ${res.status}; using rules fallback.`);
        }
      } catch (error) {
        console.error('OpenAI request failed; using rules fallback.', error);
      }
    }

    const answer = llmAnswer ?? buildRuleBasedAnswer({
      question,
      inventoryLines,
      focus,
      batches: batches ?? [],
      accountType: profile?.account_type ?? 'household',
      today,
    });
    const source = llmAnswer ? 'llm' : 'rules';

    return new Response(
      JSON.stringify({ answer, source, usedInventory: inventoryLines.length > 0 }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (error) {
    console.error('Rescue assistant request failed.', error);
    return new Response(
      JSON.stringify({ error: 'Something went wrong. Please try again.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});

// ---------- deterministic fallback assistant ----------

function buildRuleBasedAnswer(ctx: {
  question: string;
  inventoryLines: string[];
  focus: InventoryProduct | null;
  batches: InventoryBatch[];
  accountType: string;
  today: string;
}): string {
  const q = ctx.question.toLowerCase();
  const isBusiness = ctx.accountType === 'business';

  // Parse inventory lines into structured items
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
    return "Your inventory is currently empty. Add products with their expiry dates first, then ask me how to use them before they expire.";
  }

  // "use first" questions
  if (q.includes('first') || q.includes('prioritize') || q.includes('priority')) {
    const sorted = [...items].sort((a, b) => a.days - b.days);
    const top = sorted.slice(0, 5);
    return `Based on expiry urgency, use these first:\n\n${top
      .map((it, i) => `${i + 1}. **${it.name}** — ${it.qty} ${it.unit}, expires ${it.expiry} (${it.days < 0 ? 'already expired' : `${it.days} day${it.days === 1 ? '' : 's'} left`})`)
      .join('\n')}\n\nPlan your next meals or actions around these items before touching anything with a longer shelf life.${top.some((t) => t.days < 0) ? '\n\nNote: items already expired should be recorded as wastage and disposed of safely — they are not safe to consume.' : ''}`;
  }

  // focus product question or name match
  const focusName = ctx.focus?.name?.toLowerCase();
  const matched = items.find((it) => focusName && it.name.toLowerCase().includes(focusName))
    ?? items.find((it) => q.split(/\s+/).some((w) => w.length > 3 && it.name.toLowerCase().includes(w)));
  const target = matched ?? items.sort((a, b) => a.days - b.days)[0];

  if (target) {
    if (target.days < 0) {
      if (target.medicine) {
        return `**${target.name}** has expired. Do not use, sell, discount, or repurpose expired medicines. Take them to a pharmacy take-back program or follow your local guidelines for safe medicine disposal. Keep them out of reach of children and do not flush them unless the label says it is safe.`;
      }
      return `**${target.name}** has expired (${target.expiry}). It is not safe to consume, cook with, sell, or donate — cooking does not make spoiled food safe. Please record it as wastage in ExpireSmart and dispose of it according to your local waste guidelines (some packaging and organics can be recycled or composted).`;
    }
  }

  // category-based advice for the target
  const advice = getCategoryAdvice(target.category, target.name, isBusiness);
  const urgency = target.days <= 1
    ? `This expires ${target.days === 0 ? 'today' : 'tomorrow'} — act now.`
    : target.days <= 3
      ? `You have about ${target.days} days left — plan to use it soon.`
      : `You have about ${target.days} days left.`;

  return `Here are practical options for **${target.name}** (${target.qty} ${target.unit}, expires ${target.expiry}). ${urgency}\n\n${advice}\n\n**Storage tip:** check that it has been stored correctly (e.g. refrigerated items kept cold); improper storage shortens real shelf life even before the printed date.\n\n_Note: this is a rule-based suggestion. Connect an AI API key for richer, LLM-powered recommendations._`;
}

function getCategoryAdvice(category: string, name: string, isBusiness: boolean): string {
  const biz = isBusiness ? `\n\n**Business idea:** consider a bundle or promotion featuring this item with complementary products, and prioritize rotating it to the front of the shelf (FEFO).` : '';
  switch (category.toLowerCase()) {
    case 'dairy':
      return `**Ways to use it:** smoothies, pancakes, baked dishes, creamy sauces, or cooking grains like rice and oats.\n**Preserve it:** many dairy items freeze well (milk up to 3 months; grate hard cheese before freezing). Use-by dates matter most for fresh dairy — check for off smells or curdling before use.${biz}`;
    case 'fruits':
      return `**Ways to use it:** eat fresh, blend into smoothies, bake into muffins or crumbles, simmer into compote or jam, or freeze for later smoothies.\n**Preserve it:** overripe fruit is perfect for baking or freezing; slightly soft fruit is fine cooked.${biz}`;
    case 'vegetables':
      return `**Ways to use it:** soups, stir-fries, roasted tray bakes, frittatas, or blended into sauces.\n**Preserve it:** blanch and freeze, pickle, or roast and store in oil for a few days. Wilting vegetables revive in ice water for salads.${biz}`;
    case 'grains':
      return `**Ways to use it:** batch-cook and freeze portions, make salads or bowls, bake with flour, or use bread for croutons, breadcrumbs, or French toast.\n**Preserve it:** keep dry grains airtight; freeze bread to stop mould.${biz}`;
    case 'packaged foods':
      return `**Ways to use it:** use as the base of a meal, combine with fresh produce, or portion into lunch boxes.\n**Preserve it:** keep sealed and dry; check that cans and packets are intact.${biz}`;
    case 'beverages':
      return `**Ways to use it:** use in cooking (e.g. juice in marinades or baking), iced drinks, or mocktails.\n**Preserve it:** keep sealed and refrigerated after opening.${biz}`;
    case 'personal care':
      return `Use as intended while in date and stored per the label. If it is approaching expiry, prioritize daily-use items. Do not share personal care items, and dispose of anything that has changed smell, colour, or texture.${biz}`;
    case 'medicines':
      return `Medicines need careful stock rotation: use the earliest-expiring packs first and keep them stored per label conditions. Check expiry dates regularly. Expired medicines must NOT be used, sold, discounted, or repurposed — take them to a pharmacy take-back or follow local disposal guidelines.${biz}`;
    case 'cleaning products':
      return `Use per the product label — never mix different cleaning chemicals (especially bleach with anything else). If it is expiring or degraded, dispose of it at a hazardous waste collection point rather than the drain, unless the label says otherwise.${biz}`;
    default:
      return `**Ways to use it:** plan a meal around it, pair it with items expiring around the same time, or portion and freeze what you cannot use in time.\n**Preserve it:** correct storage (cool, dark, sealed) buys you extra days on most items.${biz}`;
  }
}
