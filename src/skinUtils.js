const CDRAGON_SKINS_URL =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/skins.json';
const CDRAGON_ASSET_BASE =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default';

export const SKINS_CACHE_KEY = 'lol-skins-cache';
export const SKIN_OWNERSHIP_KEY = 'skin_ownership_state';

export const OWNERSHIP_CYCLE = ['none', 'owned', 'shard'];

export const SKIN_CHALLENGES = {
  'Need a Bigger Closet': { type: 'closet' },
  'Fashion Forward': { type: 'flat', filter: 'all' },
  'Fancy Garb': { type: 'flat', filter: 'epic' },
  'Vintage Look': { type: 'flat', filter: 'legacy' },
  'Formal Attire': { type: 'flat', filter: 'mythic' },
  'Haute Couture': { type: 'flat', filter: 'ultimate' },
  'Legendary Wardrobe': { type: 'flat', filter: 'legendary' },
};

export const SKIN_CHALLENGE_TIERS = {
  'Need a Bigger Closet': [1, 3, 5, 10, 25, 50, 75],
  'Fashion Forward': [1, 5, 10, 30, 75, 200, 500],
  'Fancy Garb': [1, 10, 25, 50, 100, 175, 250],
  'Vintage Look': [1, 10, 20, 40, 60, 100, 200],
  'Formal Attire': [1, 3, 6, 10, 15, 20, 25],
  'Haute Couture': [1, 2, 3, 4, 5, 6, 7],
  'Legendary Wardrobe': [1, 3, 7, 12, 20, 30, 45],
};

/** Convert a CommunityDragon asset path into a usable image URL. */
export function cdragonAssetUrl(path) {
  if (!path) return null;
  return `${CDRAGON_ASSET_BASE}/${path.replace('/lol-game-data/assets/', '').toLowerCase()}`;
}

export function getChampionKeyFromSkinId(skinId) {
  return Math.floor(Number(skinId) / 1000);
}

export function nextOwnershipState(current) {
  const idx = OWNERSHIP_CYCLE.indexOf(current || 'none');
  return OWNERSHIP_CYCLE[(idx + 1) % OWNERSHIP_CYCLE.length];
}

export function loadSkinOwnership() {
  try {
    return JSON.parse(localStorage.getItem(SKIN_OWNERSHIP_KEY)) || {};
  } catch {
    return {};
  }
}

export function saveSkinOwnership(state) {
  localStorage.setItem(SKIN_OWNERSHIP_KEY, JSON.stringify(state));
}

function slimSkin(skin) {
  return {
    id: skin.id,
    name: skin.name,
    isBase: !!skin.isBase,
    rarity: skin.rarity || 'kNoRarity',
    isLegacy: !!skin.isLegacy,
    splashPath: skin.splashPath || skin.uncenteredSplashPath || skin.tilePath || null,
    skinClassification: skin.skinClassification || 'kChampion',
  };
}

function readSkinsCache() {
  try {
    const raw = localStorage.getItem(SKINS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.skins?.length) return null;
    return parsed.skins;
  } catch {
    return null;
  }
}

function writeSkinsCache(skins) {
  try {
    localStorage.setItem(
      SKINS_CACHE_KEY,
      JSON.stringify({ cachedAt: Date.now(), skins })
    );
  } catch (err) {
    console.warn('Unable to cache skins catalog', err);
  }
}

/** Fetch (or restore from cache) non-base champion skins. */
export async function loadSkinsCatalog() {
  const cached = readSkinsCache();
  if (cached) {
    // Refresh in the background; return cache immediately.
    refreshSkinsCatalog().catch(() => {});
    return cached;
  }
  return refreshSkinsCatalog();
}

async function refreshSkinsCatalog() {
  const res = await fetch(CDRAGON_SKINS_URL);
  if (!res.ok) throw new Error(`Failed to fetch skins.json (${res.status})`);
  const data = await res.json();
  const skins = Object.values(data)
    .filter((s) => !s.isBase && s.skinClassification !== 'kGeneric')
    .map(slimSkin);
  writeSkinsCache(skins);
  return skins;
}

export function filterSkinsForChallenge(skins, challengeFilter) {
  switch (challengeFilter) {
    case 'legacy':
      return skins.filter((s) => s.isLegacy);
    case 'epic':
      return skins.filter((s) => s.rarity === 'kEpic');
    case 'mythic':
      return skins.filter((s) => s.rarity === 'kMythic');
    case 'ultimate':
      return skins.filter((s) => s.rarity === 'kUltimate');
    case 'legendary':
      return skins.filter((s) => s.rarity === 'kLegendary');
    case 'all':
    default:
      return skins;
  }
}

export function getOwnership(ownership, skinId) {
  return ownership[String(skinId)] || ownership[skinId] || 'none';
}

export function countChampionSkins(skins, ownership, championNumericKey) {
  const champSkins = skins.filter(
    (s) => getChampionKeyFromSkinId(s.id) === championNumericKey
  );
  let owned = 0;
  let shards = 0;
  for (const skin of champSkins) {
    const state = getOwnership(ownership, skin.id);
    if (state === 'owned') owned += 1;
    else if (state === 'shard') shards += 1;
  }
  return {
    total: champSkins.length,
    owned,
    shards,
    ownedPlusShards: owned + shards,
  };
}

export function getClosetChampionStatus(counts) {
  if (counts.owned >= 5) return 'completed';
  if (counts.ownedPlusShards >= 5) return 'potential';
  return 'incomplete';
}

export function countOwnedSkins(skins, ownership) {
  let owned = 0;
  let shards = 0;
  for (const skin of skins) {
    const state = getOwnership(ownership, skin.id);
    if (state === 'owned') owned += 1;
    else if (state === 'shard') shards += 1;
  }
  return { owned, shards, ownedPlusShards: owned + shards, total: skins.length };
}

export function matchesOwnershipFilter(state, filter) {
  if (!filter || filter === 'all') return true;
  if (filter === 'owned') return state === 'owned';
  if (filter === 'shards') return state === 'shard';
  if (filter === 'unowned') return state === 'none';
  return true;
}
