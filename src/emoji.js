// The emoji that stands for a badge where the badge itself can't show: in front of a task's title in Google
// Tasks and Google Calendar (src/google.js). Inside Honeydew the flat icons are used. Same names as src/badges.js.
export const EMOJI = {
  heart: '❤️', pill: '💊', pharmacy: '⚕️', tooth: '🦷', doctor: '🩺', stethoscope: '🩺', hospital: '🏥', vaccine: '💉', pulse: '💓', blood: '🩸', bandage: '🩹', thermometer: '🌡️', sick: '🤒', mask: '😷', eye: '👁️', ear: '👂', mind: '🧠', calm: '🧘', spa: '💆', sleep: '😴', scale: '⚖️', gym: '🏋️', run: '🏃', handwash: '🧼', soap: '🧴',
  bulb: '💡', wrench: '🔧', home: '🏠', trash: '🗑️', drop: '💧', broom: '🧹', laundry: '🧺', iron: '👔', hanger: '👕', fridge: '🧊', microwave: '🍲', blender: '🥤', bed: '🛏️', bath: '🛁', shower: '🚿', sofa: '🛋️', window: '🪟', door: '🚪', garage: '🚗', roof: '🏠', fence: '🚧', deck: '🪵', key: '🔑', lock: '🔒', plug: '🔌', bolt: '⚡', battery: '🔋', fire: '🔥', snow: '❄️', sun: '☀️', air: '💨', hvac: '🌡️', paint: '🎨', hammer: '🔨', tools: '🛠️', saw: '🪚', pipe: '🚰', recycle: '♻️', compost: '🌱', grill: '🍖', pool: '🏊',
  paw: '🐾', cat: '🐱', dog: '🐶', walk: '🐕', bone: '🦴', bird: '🐦', fish: '🐟', fishbowl: '🐠', rodent: '🐹', turtle: '🐢', snake: '🐍', horse: '🐴', cow: '🐮', pig: '🐷', sheep: '🐑', duck: '🦆', owl: '🦉', bee: '🐝', butterfly: '🦋', ladybug: '🐞', spider: '🕷️', snail: '🐌', bat: '🦇', elephant: '🐘', penguin: '🐧', dolphin: '🐬', rabbit: '🐰', bug: '🐛',
  leaf: '🍃', grass: '🌿', yard: '🏡', tree: '🌳', forest: '🌲', flower: '🌸', farm: '🚜',
  car: '🚗', gas: '⛽', charger: '🔌', carwash: '🚿', repair: '🔧', bike: '🚲', scooter: '🛵', bus: '🚌', train: '🚆', taxi: '🚕', plane: '✈️', boat: '⛵', luggage: '🧳', map: '🗺️', globe: '🌍',
  cart: '🛒', bag: '🛍️', store: '🏪', tag: '🏷️', box: '📦', truck: '🚚', food: '🍴', lunch: '🍔', pizza: '🍕', coffee: '☕', bar: '🍸', bottle: '🍾', egg: '🥚', bread: '🥐', cookie: '🍪', cake: '🎂', icecream: '🍦',
  person: '🧑', family: '👪', group: '👥', baby: '👶', crib: '👶', toys: '🧸', elder: '🧓', access: '♿', smile: '🙂', thumb: '👍', care: '🤲', chat: '💬',
  phone: '📞', mail: '✉️', money: '💵', card: '💳', bank: '🏦', piggy: '🐖', receipt: '🧾', bill: '🧾', law: '⚖️', id: '🪪', vote: '🗳️', work: '💼', school: '🏫', book: '📖', library: '📚', post: '📮', document: '📄', sign: '✍️', scissors: '✂️', computer: '💻', printer: '🖨️', wifi: '📶', shield: '🛡️', science: '🧪', calc: '🧮',
  tv: '📺', movie: '🎬', camera: '📷', video: '📹', music: '🎵', piano: '🎹', mic: '🎤', art: '🎨', theater: '🎭', game: '🎮', soccer: '⚽', basketball: '🏀', tennis: '🎾', golf: '⛳', hike: '🥾', kayak: '🛶', ski: '⛷️', beach: '🏖️', party: '🎉', gift: '🎁', ticket: '🎟️',
  calendar: '📅', flag: '🚩', star: '⭐', warning: '⚠️', clock: '🕒', alarm: '⏰', timer: '⏱️', hourglass: '⏳', again: '🔁', pin: '📌', bell: '🔔', idea: '💡', help: '❓',
};

// "🦷 Cleaning" for a task with the tooth badge. Without a badge, just the name.
export const withEmoji = (name, badge) => (EMOJI[badge] ? `${EMOJI[badge]} ${name}` : name);

// A title from Google without the emoji in front, whichever it is, so it never becomes part of a task's name.
export const withoutEmoji = (title) => title.replace(/^(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]+\s*)+(?=\S)/u, '');
