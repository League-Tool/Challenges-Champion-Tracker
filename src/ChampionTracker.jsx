import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  SKIN_CHALLENGES,
  SKIN_CHALLENGE_TIERS,
  SKIN_OWNERSHIP_KEY,
  loadSkinsCatalog,
  loadSkinOwnership,
  saveSkinOwnership,
  nextOwnershipState,
  cdragonAssetUrl,
  getChampionKeyFromSkinId,
  filterSkinsForChallenge,
  getOwnership,
  countChampionSkins,
  getClosetChampionStatus,
  countOwnedSkins,
  matchesOwnershipFilter,
} from './skinUtils';

// Progress tiers and thresholds per challenge
const CHALLENGE_TIERS = {
  'All Random All Champions': [1, 5, 15, 30, 50, 100, 150],
  Invincible: [2, 5, 10, 15, 30, 50, 75],
  Perfectionist: [1, 5, 15, 30, 50, 100, 150],
  'Jack of All Champs': [10, 25, 50, 75, 100, 125, 150],
  'Protean Override': [3, 5, 10, 15, 30, 75, 100],
  'Same Penta, Different Champ': [1, 3, 5, 10, 15, 20, 30],
  ...SKIN_CHALLENGE_TIERS,
};

const TIER_NAMES = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master'];

const DD_BASE = 'https://ddragon.leagueoflegends.com';
const CHAMPION_CHALLENGES = [
  'All Random All Champions',
  'Perfectionist',
  'Invincible',
  'Jack of All Champs',
  'Protean Override',
  'Same Penta, Different Champ',
];
const challenges = [...CHAMPION_CHALLENGES, ...Object.keys(SKIN_CHALLENGES)];

const sizes = {
  small: { imgWidth: 60, minMax: 80 },
  medium: { imgWidth: 80, minMax: 100 },
  large: { imgWidth: 100, minMax: 120 },
};

// Splash art from CDragon is full-resolution; we scale it in CSS.
const skinSizes = {
  small: { imgWidth: 140, minMax: 168 },
  medium: { imgWidth: 200, minMax: 228 },
  large: { imgWidth: 280, minMax: 308 },
};

const OWNERSHIP_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'owned', label: 'Owned' },
  { id: 'shards', label: 'Shards' },
  { id: 'unowned', label: 'Unowned' },
];

function computeTier(completed, thresholds) {
  let currentTierIndex = 0;
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (completed >= thresholds[i]) {
      currentTierIndex = i;
      break;
    }
  }
  const nextTierIndex = currentTierIndex + 1;
  return {
    currentTier: TIER_NAMES[currentTierIndex],
    nextTierName: nextTierIndex < TIER_NAMES.length ? TIER_NAMES[nextTierIndex] : null,
    nextTierCount: nextTierIndex < thresholds.length ? thresholds[nextTierIndex] : null,
    maxThreshold: thresholds[thresholds.length - 1],
  };
}

function ProgressBar({ completed, potential, thresholds, unitLabel }) {
  const { currentTier, nextTierName, nextTierCount, maxThreshold } = computeTier(
    completed,
    thresholds
  );
  const percent = Math.min(100, Math.round((completed / maxThreshold) * 100));

  return (
    <div className="progress-container">
      <div className="progress-header">
        <span className="progress-title">Progress</span>
        <span className="progress-count">
          {completed}
          {potential != null && potential !== completed ? ` (${potential})` : ''} / {maxThreshold}{' '}
          {unitLabel}
        </span>
      </div>
      <div className="progress-bar-bg">
        <div
          className="progress-bar-fill"
          style={{
            width: percent + '%',
            justifyContent: percent > 10 ? 'flex-end' : 'center',
          }}
        >
          {percent}%
        </div>
      </div>
      <div className="progress-footer">
        <span className="tier-label">Tier: {currentTier}</span>
        <span className="next-tier">
          {nextTierName
            ? `Next: ${nextTierName} (${Math.max(0, nextTierCount - completed)} more)`
            : 'Max tier reached!'}
        </span>
      </div>
    </div>
  );
}

function SkinCard({ skin, ownership, imgWidth, onCycle, championName }) {
  const state = getOwnership(ownership, skin.id);
  const imgSrc = cdragonAssetUrl(skin.splashPath);
  const label = championName ? `${championName} — ${skin.name}` : skin.name;

  return (
    <div
      className={`skin-item skin-state-${state}`}
      onClick={() => onCycle(skin.id)}
      title={`${label} (${state})`}
    >
      <div className="skin-image-wrap" style={{ width: imgWidth }}>
        {imgSrc ? (
          <img className="skin-image" src={imgSrc} alt={skin.name} loading="lazy" />
        ) : (
          <div className="skin-image skin-image-fallback">{skin.name}</div>
        )}
        {state === 'owned' && <span className="skin-badge owned-badge">✓</span>}
        {state === 'shard' && <span className="skin-badge shard-badge">◆</span>}
      </div>
      <div className="skin-name">{skin.name}</div>
      {championName && <div className="skin-champ-name">{championName}</div>}
    </div>
  );
}

const ChampionTracker = () => {
  const [allChampions, setAllChampions] = useState([]);
  const [version, setVersion] = useState('');
  const [loading, setLoading] = useState(true);
  const [showDone, setShowDone] = useState(() => {
    return localStorage.getItem('lol-challenges-show-completed') === 'true';
  });
  const [currentChallenge, setCurrentChallenge] = useState(() => {
    return localStorage.getItem('lol-challenges-current') || 'All Random All Champions';
  });
  const [iconSize, setIconSize] = useState(() => {
    return localStorage.getItem('lol-challenges-icon-size') || 'medium';
  });
  const [progressObj, setProgressObj] = useState({});
  const [allSkins, setAllSkins] = useState([]);
  const [skinOwnership, setSkinOwnership] = useState(() => loadSkinOwnership());
  const [searchQuery, setSearchQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState('all');
  const [sortMode, setSortMode] = useState(() => {
    return localStorage.getItem('lol-challenges-sort') || 'name';
  });
  const [closetChampionId, setClosetChampionId] = useState(null);
  const savedScrollRef = useRef(0);
  const fileInputRef = useRef(null);

  const isSkinChallenge = Boolean(SKIN_CHALLENGES[currentChallenge]);
  const skinChallengeMeta = SKIN_CHALLENGES[currentChallenge];

  const championsByKey = useMemo(() => {
    const map = new Map();
    for (const champ of allChampions) {
      map.set(parseInt(champ.key, 10), champ);
    }
    return map;
  }, [allChampions]);

  const championsById = useMemo(() => {
    const map = new Map();
    for (const champ of allChampions) {
      map.set(champ.id, champ);
    }
    return map;
  }, [allChampions]);

  const doneChampions = useMemo(() => {
    if (isSkinChallenge || allChampions.length === 0) return [];
    const savedProgress = progressObj[currentChallenge] || [];
    return allChampions
      .filter((champ) => savedProgress.includes(champ.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [isSkinChallenge, allChampions, progressObj, currentChallenge]);

  const availableChampions = useMemo(() => {
    if (isSkinChallenge || allChampions.length === 0) return [];
    const savedProgress = progressObj[currentChallenge] || [];
    return allChampions
      .filter((champ) => !savedProgress.includes(champ.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [isSkinChallenge, allChampions, progressObj, currentChallenge]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const vRes = await fetch(`${DD_BASE}/api/versions.json`);
        const vData = await vRes.json();
        const latestVersion = vData[0];
        setVersion(latestVersion);

        const [cRes, skins] = await Promise.all([
          fetch(`${DD_BASE}/cdn/${latestVersion}/data/en_US/champion.json`),
          loadSkinsCatalog(),
        ]);
        const cData = await cRes.json();

        const formatted = Object.values(cData.data).map((champ) => ({
          name: champ.name,
          id: champ.id,
          key: champ.key,
          lanes: champ.tags,
        }));

        setAllChampions(formatted);
        setAllSkins(skins);

        const savedProgressObj = JSON.parse(localStorage.getItem('lol-challenges-progress')) || {};
        setProgressObj(savedProgressObj);

        setLoading(false);
      } catch (err) {
        console.error('Failed to fetch League data', err);
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  useEffect(() => {
    localStorage.setItem('lol-challenges-current', currentChallenge);
  }, [currentChallenge]);

  useEffect(() => {
    localStorage.setItem('lol-challenges-show-completed', showDone.toString());
  }, [showDone]);

  useEffect(() => {
    localStorage.setItem('lol-challenges-icon-size', iconSize);
  }, [iconSize]);

  useEffect(() => {
    localStorage.setItem('lol-challenges-sort', sortMode);
  }, [sortMode]);

  const selectChallenge = (nextChallenge) => {
    setCurrentChallenge(nextChallenge);
    setClosetChampionId(null);
    setSearchQuery('');
    setOwnershipFilter('all');
  };

  const toggleChampion = (id) => {
    const currentProgress = progressObj[currentChallenge] || [];
    const isDone = currentProgress.includes(id);
    let newCurrentProgress;
    if (!isDone) {
      newCurrentProgress = [...currentProgress, id].sort((a, b) => {
        const champA = allChampions.find((c) => c.id === a);
        const champB = allChampions.find((c) => c.id === b);
        return champA.name.localeCompare(champB.name);
      });
    } else {
      newCurrentProgress = currentProgress.filter((i) => i !== id);
    }
    const newProgressObj = { ...progressObj, [currentChallenge]: newCurrentProgress };
    setProgressObj(newProgressObj);
    localStorage.setItem('lol-challenges-progress', JSON.stringify(newProgressObj));
  };

  const cycleSkinOwnership = (skinId) => {
    const key = String(skinId);
    const current = getOwnership(skinOwnership, key);
    const next = nextOwnershipState(current);
    const updated = { ...skinOwnership };
    if (next === 'none') {
      delete updated[key];
      delete updated[skinId];
    } else {
      updated[key] = next;
    }
    setSkinOwnership(updated);
    saveSkinOwnership(updated);
  };

  const openClosetChampion = (champId) => {
    savedScrollRef.current = window.scrollY;
    setClosetChampionId(champId);
    window.scrollTo(0, 0);
  };

  const backFromCloset = () => {
    setClosetChampionId(null);
    requestAnimationFrame(() => {
      window.scrollTo(0, savedScrollRef.current);
    });
  };

  const exportBackup = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      'lol-challenges-progress': progressObj,
      [SKIN_OWNERSHIP_KEY]: skinOwnership,
      'lol-challenges-current': currentChallenge,
      'lol-challenges-show-completed': showDone,
      'lol-challenges-icon-size': iconSize,
      'lol-challenges-sort': sortMode,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lol-challenges-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importBackup = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const nextProgress = data['lol-challenges-progress'] || data.progressObj || {};
        const nextOwnership = data[SKIN_OWNERSHIP_KEY] || data.skinOwnership || {};
        setProgressObj(nextProgress);
        localStorage.setItem('lol-challenges-progress', JSON.stringify(nextProgress));
        setSkinOwnership(nextOwnership);
        saveSkinOwnership(nextOwnership);
        if (data['lol-challenges-current']) {
          selectChallenge(data['lol-challenges-current']);
        } else {
          setClosetChampionId(null);
          setSearchQuery('');
          setOwnershipFilter('all');
        }
        if (typeof data['lol-challenges-show-completed'] === 'boolean') {
          setShowDone(data['lol-challenges-show-completed']);
        }
        if (data['lol-challenges-icon-size']) {
          setIconSize(data['lol-challenges-icon-size']);
        }
        if (data['lol-challenges-sort']) {
          setSortMode(data['lol-challenges-sort']);
        }
        alert('Backup imported successfully.');
      } catch (err) {
        console.error(err);
        alert('Failed to import backup. Make sure the file is a valid JSON export.');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // --- Skin challenge derived data ---
  const challengeSkins = useMemo(() => {
    if (!isSkinChallenge || !skinChallengeMeta || skinChallengeMeta.type !== 'flat') return [];
    return filterSkinsForChallenge(allSkins, skinChallengeMeta.filter);
  }, [isSkinChallenge, skinChallengeMeta, allSkins]);

  const closetChampStats = useMemo(() => {
    if (!isSkinChallenge || skinChallengeMeta?.type !== 'closet') return [];
    return allChampions
      .map((champ) => {
        const numericKey = parseInt(champ.key, 10);
        const counts = countChampionSkins(allSkins, skinOwnership, numericKey);
        const status = getClosetChampionStatus(counts);
        return { champ, counts, status };
      })
      .sort((a, b) => a.champ.name.localeCompare(b.champ.name));
  }, [isSkinChallenge, skinChallengeMeta, allChampions, allSkins, skinOwnership]);

  const closetCompleted = closetChampStats.filter((c) => c.status === 'completed').length;
  const closetPotential = closetChampStats.filter(
    (c) => c.status === 'completed' || c.status === 'potential'
  ).length;

  const flatSkinCounts = useMemo(
    () => countOwnedSkins(challengeSkins, skinOwnership),
    [challengeSkins, skinOwnership]
  );

  const selectedClosetChamp = closetChampionId ? championsById.get(closetChampionId) : null;
  const closetDrillSkins = useMemo(() => {
    if (!selectedClosetChamp) return [];
    const key = parseInt(selectedClosetChamp.key, 10);
    return allSkins
      .filter((s) => getChampionKeyFromSkinId(s.id) === key)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedClosetChamp, allSkins]);

  const closetDrillCounts = useMemo(() => {
    if (!selectedClosetChamp) return { owned: 0, shards: 0, ownedPlusShards: 0, total: 0 };
    return countChampionSkins(
      allSkins,
      skinOwnership,
      parseInt(selectedClosetChamp.key, 10)
    );
  }, [selectedClosetChamp, allSkins, skinOwnership]);

  const champOwnedByKey = useMemo(() => {
    const map = new Map();
    for (const champ of allChampions) {
      const key = parseInt(champ.key, 10);
      map.set(key, countChampionSkins(allSkins, skinOwnership, key).owned);
    }
    return map;
  }, [allChampions, allSkins, skinOwnership]);

  const q = searchQuery.trim().toLowerCase();

  const filteredChampionList = useMemo(() => {
    const list = showDone
      ? [...availableChampions, ...doneChampions].sort((a, b) => a.name.localeCompare(b.name))
      : availableChampions;
    if (!q) return list;
    return list.filter((c) => c.name.toLowerCase().includes(q));
  }, [availableChampions, doneChampions, showDone, q]);

  const filteredClosetChamps = useMemo(() => {
    let list = closetChampStats;
    if (q) {
      list = list.filter((c) => c.champ.name.toLowerCase().includes(q));
    }
    // Ownership filter on Closet grid: based on whether champ has matching skins
    if (ownershipFilter !== 'all') {
      list = list.filter(({ champ }) => {
        const key = parseInt(champ.key, 10);
        const skins = allSkins.filter((s) => getChampionKeyFromSkinId(s.id) === key);
        return skins.some((s) =>
          matchesOwnershipFilter(getOwnership(skinOwnership, s.id), ownershipFilter)
        );
      });
    }
    const sorted = [...list];
    if (sortMode === 'owned') {
      sorted.sort((a, b) => {
        if (b.counts.owned !== a.counts.owned) return b.counts.owned - a.counts.owned;
        return a.champ.name.localeCompare(b.champ.name);
      });
    } else {
      sorted.sort((a, b) => a.champ.name.localeCompare(b.champ.name));
    }
    return sorted;
  }, [closetChampStats, q, ownershipFilter, allSkins, skinOwnership, sortMode]);

  const filteredFlatSkins = useMemo(() => {
    let list = challengeSkins;
    if (q) {
      list = list.filter((s) => {
        const champ = championsByKey.get(getChampionKeyFromSkinId(s.id));
        const champName = champ?.name || '';
        return (
          s.name.toLowerCase().includes(q) || champName.toLowerCase().includes(q)
        );
      });
    }
    if (ownershipFilter !== 'all') {
      list = list.filter((s) =>
        matchesOwnershipFilter(getOwnership(skinOwnership, s.id), ownershipFilter)
      );
    }
    return [...list].sort((a, b) => {
      const ka = getChampionKeyFromSkinId(a.id);
      const kb = getChampionKeyFromSkinId(b.id);
      const ca = championsByKey.get(ka)?.name || '';
      const cb = championsByKey.get(kb)?.name || '';
      if (sortMode === 'owned') {
        const ownedA = champOwnedByKey.get(ka) || 0;
        const ownedB = champOwnedByKey.get(kb) || 0;
        if (ownedB !== ownedA) return ownedB - ownedA;
      }
      const byChamp = ca.localeCompare(cb);
      if (byChamp !== 0) return byChamp;
      return a.name.localeCompare(b.name);
    });
  }, [challengeSkins, q, ownershipFilter, skinOwnership, championsByKey, sortMode, champOwnedByKey]);

  const filteredDrillSkins = useMemo(() => {
    let list = closetDrillSkins;
    if (q) list = list.filter((s) => s.name.toLowerCase().includes(q));
    if (ownershipFilter !== 'all') {
      list = list.filter((s) =>
        matchesOwnershipFilter(getOwnership(skinOwnership, s.id), ownershipFilter)
      );
    }
    return list;
  }, [closetDrillSkins, q, ownershipFilter, skinOwnership]);

  if (loading) return <div>Loading Champions...</div>;

  const thresholds = CHALLENGE_TIERS[currentChallenge] || [1, 5, 15, 30, 50, 100, 150];
  const championCompleted = doneChampions.length;

  const renderControls = () => (
    <div className="controls-row">
      <select
        className="challenge-select"
        value={currentChallenge}
        onChange={(e) => selectChallenge(e.target.value)}
      >
        {[...challenges].sort((a, b) => a.localeCompare(b)).map((c) => (
          <option className="select-option" key={c} value={c}>
            {c}
          </option>
        ))}
      </select>

      {!isSkinChallenge && (
        <label className="show-completed">
          <input
            className="checkbox"
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
          />
          <span className="checkbox-label">Show Completed</span>
        </label>
      )}

      <div className="controls-right">
        {renderIconSizeButtons()}

        <div className="backup-buttons">
          <button className="icon-button backup-button" onClick={exportBackup} type="button">
            Export
          </button>
          <button
            className="icon-button backup-button"
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            Import
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={importBackup}
          />
        </div>
      </div>
    </div>
  );

  const renderIconSizeButtons = () => (
    <div className="icon-buttons">
      {['small', 'medium', 'large'].map((size) => (
        <button
          key={size}
          className="icon-button"
          style={{ backgroundColor: iconSize === size ? '#c8aa6e' : '#2a2a2a' }}
          onClick={() => setIconSize(size)}
        >
          {size[0].toUpperCase()}
        </button>
      ))}
    </div>
  );

  const renderSearchAndFilters = () => (
    <div className="filter-row">
      <input
        className="search-input"
        type="search"
        placeholder={isSkinChallenge ? 'Search skins / champions...' : 'Search champions...'}
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
      />
      {isSkinChallenge && !closetChampionId && (
        <select
          className="challenge-select sort-select"
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value)}
          aria-label="Sort"
        >
          <option className="select-option" value="name">
            Sort: Name
          </option>
          <option className="select-option" value="owned">
            Sort: Skins owned
          </option>
        </select>
      )}
      {isSkinChallenge && (
        <div className="ownership-filters">
          {OWNERSHIP_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`filter-chip ${ownershipFilter === f.id ? 'active' : ''}`}
              onClick={() => setOwnershipFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // Closet drill-down view
  if (isSkinChallenge && skinChallengeMeta?.type === 'closet' && selectedClosetChamp) {
    return (
      <div className="main-container">
        <div className="title-container">
          <h1 className="title">LoL Challenges Champion Tracker</h1>
        </div>
        <div className="drill-header">
          <button type="button" className="back-button" onClick={backFromCloset}>
            ← Back
          </button>
          <div className="drill-title-block">
            <h2 className="drill-title">{selectedClosetChamp.name}</h2>
            <span className="drill-count">
              {closetDrillCounts.owned}
              {closetDrillCounts.shards > 0 ? ` (${closetDrillCounts.ownedPlusShards})` : ''} /{' '}
              {closetDrillCounts.total} skins
            </span>
          </div>
          {renderIconSizeButtons()}
        </div>
        {renderSearchAndFilters()}
        <div
          className="champion-grid skin-grid"
          style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${skinSizes[iconSize].minMax}px, 1fr))` }}
        >
          {filteredDrillSkins.map((skin) => (
            <SkinCard
              key={skin.id}
              skin={skin}
              ownership={skinOwnership}
              imgWidth={skinSizes[iconSize].imgWidth}
              onCycle={cycleSkinOwnership}
            />
          ))}
        </div>
        <div className="footer">Made by fishb0ne</div>
      </div>
    );
  }

  return (
    <div className="main-container">
      <div className="title-container">
        <h1 className="title">LoL Challenges Champion Tracker</h1>
      </div>

      {renderControls()}
      {renderSearchAndFilters()}

      {/* Champion challenges */}
      {!isSkinChallenge && (
        <>
          <ProgressBar
            completed={championCompleted}
            thresholds={thresholds}
            unitLabel="champions"
          />
          <div
            className="champion-grid"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${sizes[iconSize].minMax}px, 1fr))`,
            }}
          >
            {filteredChampionList.map((champ) => {
              const isCompleted = progressObj[currentChallenge]?.includes(champ.id) || false;
              return (
                <div
                  className="champion-item"
                  style={{
                    opacity: isCompleted ? 0.4 : 1,
                    position: 'relative',
                  }}
                  key={champ.id}
                  onClick={() => toggleChampion(champ.id)}
                >
                  <img
                    className="champion-image"
                    style={{
                      width: `${sizes[iconSize].imgWidth}px`,
                      border: isCompleted ? '3px solid #c8aa6e' : '3px solid transparent',
                      filter: isCompleted ? 'grayscale(100%)' : 'none',
                    }}
                    src={`${DD_BASE}/cdn/${version}/img/champion/${champ.id}.png`}
                    alt={champ.name}
                  />
                  <div
                    className="champion-name"
                    style={{
                      marginTop: isCompleted ? '0px' : '5px',
                      fontWeight: isCompleted ? 'bold' : 'normal',
                    }}
                  >
                    {champ.name}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Need a Bigger Closet — champion grid */}
      {isSkinChallenge && skinChallengeMeta?.type === 'closet' && (
        <>
          <ProgressBar
            completed={closetCompleted}
            potential={closetPotential}
            thresholds={thresholds}
            unitLabel="champions"
          />
          <div
            className="champion-grid"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${sizes[iconSize].minMax}px, 1fr))`,
            }}
          >
            {filteredClosetChamps.map(({ champ, counts, status }) => (
              <div
                className={`champion-item closet-champ closet-${status}`}
                key={champ.id}
                onClick={() => openClosetChampion(champ.id)}
              >
                <img
                  className="champion-image"
                  style={{ width: `${sizes[iconSize].imgWidth}px` }}
                  src={`${DD_BASE}/cdn/${version}/img/champion/${champ.id}.png`}
                  alt={champ.name}
                />
                <div className="champion-name">{champ.name}</div>
                <div className="skin-count-badge">
                  {counts.owned}
                  {counts.shards > 0 ? ` (${counts.ownedPlusShards})` : ''}
                </div>
                {status === 'potential' && (
                  <span className="potential-badge" title="Potential with shards">
                    ◆
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Flat skin challenges */}
      {isSkinChallenge && skinChallengeMeta?.type === 'flat' && (
        <>
          <ProgressBar
            completed={flatSkinCounts.owned}
            potential={flatSkinCounts.ownedPlusShards}
            thresholds={thresholds}
            unitLabel="skins"
          />
          <div
            className="champion-grid skin-grid"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${skinSizes[iconSize].minMax}px, 1fr))`,
            }}
          >
            {filteredFlatSkins.map((skin) => {
              const champ = championsByKey.get(getChampionKeyFromSkinId(skin.id));
              return (
                <SkinCard
                  key={skin.id}
                  skin={skin}
                  ownership={skinOwnership}
                  imgWidth={skinSizes[iconSize].imgWidth}
                  onCycle={cycleSkinOwnership}
                  championName={champ?.name}
                />
              );
            })}
          </div>
        </>
      )}

      <div className="footer">Made by fishb0ne</div>
    </div>
  );
};

export default ChampionTracker;
