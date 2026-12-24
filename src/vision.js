// Reads photos with Workers AI. Same model as bag-inventory-pwa.
import { Buffer } from 'node:buffer';

const VISION_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const MAX_FOUND = 12; // products in one photo

const NAME_RULE = '1 to 5 words, the brand if it is readable and then the product, e.g. "Barilla penne" or "Bananas"';

const NAME_PROMPT = `Name the main product in this photo for a household shopping list: food, drink, pet supplies, cleaning supplies or anything else. Ignore the background.
Reply with JSON only: {"name": "..."}
name: ${NAME_RULE}.
If there is no product, use an empty name.`;

const matchPrompt = (names) => `Which products does this photo show, for a household shopping list? Food, drink, pet supplies, cleaning supplies or anything else.
Usually it is one. List several only when the photo is clearly of several, such as groceries on a table or a shelf. List each product once, at most ${MAX_FOUND}, and ignore the background.

The household already has these items:
${names.map((name, i) => `${i + 1}. ${JSON.stringify(name)}`).join('\n') || '(none yet)'}

Reply with JSON only: {"products": [{"name": "...", "item": 3}]}
name: ${NAME_RULE}.
item: the number of the item above that is this product, or null if none is. A general item such as "Pasta" is right for any brand of it. A different product, flavor or brand than the item names is null.
If there is no product, use an empty list.`;

async function askVision(env, prompt, bytes, type, maxTokens) {
  const res = await env.AI.run(VISION_MODEL, {
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:${type};base64,${Buffer.from(bytes).toString('base64')}` } },
      ],
    }],
    max_completion_tokens: maxTokens,
    temperature: 0,
    chat_template_kwargs: { enable_thinking: false },
  });
  const reply = res.choices[0].message.content;
  return JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1));
}

const clean = (name) => (typeof name === 'string' ? name.trim().slice(0, 100) : '');

export async function suggestName(env, bytes, type) {
  return clean((await askVision(env, NAME_PROMPT, bytes, type, 100)).name);
}

// The products in a photo: [{ name, item_id }]. item_id is the one of `items` ({ id, name }) it is, or null for something new.
export async function findProducts(env, bytes, type, items) {
  const { products } = await askVision(env, matchPrompt(items.map((i) => i.name)), bytes, type, 600);
  const found = [];
  for (const product of Array.isArray(products) ? products.slice(0, MAX_FOUND) : []) {
    const name = clean(product?.name);
    const item = items[product?.item - 1] ?? items.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (!item && !name) continue;
    const next = { name: item?.name ?? name, item_id: item?.id ?? null };
    if (!found.some((f) => f.item_id === next.item_id && f.name.toLowerCase() === next.name.toLowerCase())) found.push(next);
  }
  return found;
}
