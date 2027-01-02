// The badges a task can have, by group. Each is also drawn in public/index.html and named in public/badges.js,
// and the Android app has a drawable for it (test/badges.test.mjs checks all of them).
export const BADGE_GROUPS = {
  'Health': ['heart', 'pill', 'pharmacy', 'tooth', 'doctor', 'stethoscope', 'hospital', 'vaccine', 'pulse', 'blood', 'bandage', 'thermometer', 'sick', 'mask', 'eye', 'ear', 'mind', 'calm', 'spa', 'sleep', 'scale', 'gym', 'run', 'handwash', 'soap'],
  'Home': ['bulb', 'wrench', 'home', 'trash', 'drop', 'broom', 'laundry', 'iron', 'hanger', 'fridge', 'microwave', 'blender', 'bed', 'bath', 'shower', 'sofa', 'window', 'door', 'garage', 'roof', 'fence', 'deck', 'key', 'lock', 'plug', 'bolt', 'battery', 'fire', 'snow', 'sun', 'air', 'hvac', 'paint', 'hammer', 'tools', 'saw', 'pipe', 'recycle', 'compost', 'grill', 'pool'],
  'Animals': ['paw', 'cat', 'dog', 'walk', 'bone', 'bird', 'fish', 'fishbowl', 'rodent', 'turtle', 'snake', 'horse', 'cow', 'pig', 'sheep', 'duck', 'owl', 'bee', 'butterfly', 'ladybug', 'spider', 'snail', 'bat', 'elephant', 'penguin', 'dolphin', 'rabbit', 'bug'],
  'Garden': ['leaf', 'grass', 'yard', 'tree', 'forest', 'flower', 'farm'],
  'Getting around': ['car', 'gas', 'charger', 'carwash', 'repair', 'bike', 'scooter', 'bus', 'train', 'taxi', 'plane', 'boat', 'luggage', 'map', 'globe'],
  'Food and shopping': ['cart', 'bag', 'store', 'tag', 'box', 'truck', 'food', 'lunch', 'pizza', 'coffee', 'bar', 'bottle', 'egg', 'bread', 'cookie', 'cake', 'icecream'],
  'People': ['person', 'family', 'group', 'baby', 'crib', 'toys', 'elder', 'access', 'smile', 'thumb', 'care', 'chat'],
  'Money and work': ['phone', 'mail', 'money', 'card', 'bank', 'piggy', 'receipt', 'bill', 'law', 'id', 'vote', 'work', 'school', 'book', 'library', 'post', 'document', 'sign', 'scissors', 'computer', 'printer', 'wifi', 'shield', 'science', 'calc'],
  'Fun': ['tv', 'movie', 'camera', 'video', 'music', 'piano', 'mic', 'art', 'theater', 'game', 'soccer', 'basketball', 'tennis', 'golf', 'hike', 'kayak', 'ski', 'beach', 'party', 'gift', 'ticket'],
  'Time and notes': ['calendar', 'flag', 'star', 'warning', 'clock', 'alarm', 'timer', 'hourglass', 'again', 'pin', 'bell', 'idea', 'help'],
};
export const BADGES = Object.values(BADGE_GROUPS).flat();
