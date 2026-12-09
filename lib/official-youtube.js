'use strict';

const TMS_CHANNEL_URL = 'https://tmsanime.com/anime-on-tms-official-channel';

// Playlists are linked from TMS Entertainment's official anime channel page.
// Match only explicit title aliases so unrelated shows never get the wrong video.
const OFFICIAL_YOUTUBE_PLAYLISTS = [
  {
    title: 'GOD MARS',
    playlistId: 'PLj2Ugc-vxcWGDWFMIlD5i-gz3u2s4tMa-',
    aliases: ['GOD MARS', 'Six God Combination Godmars', 'Rokushin Gattai God Mars']
  },
  {
    title: 'We Rent Tsukumogami',
    playlistId: 'PLj2Ugc-vxcWHnPJDXLZMmBqVm37XnI06x',
    aliases: ['We Rent Tsukumogami', 'Tsukumogami Kashimasu']
  },
  {
    title: 'The Gutsy Frog',
    playlistId: 'PLj2Ugc-vxcWG_zTnv_Bzlo_T9tG2xDmzD',
    aliases: ['The Gutsy Frog', 'Dokonjo Gaeru', 'Dokonjō Gaeru']
  },
  {
    title: 'Galaxy High School',
    playlistId: 'PLj2Ugc-vxcWF4xi3UUb5C52EXCw31hISR',
    aliases: ['Galaxy High', 'Galaxy High School']
  },
  {
    title: 'Lupin the 3rd Part 2',
    playlistId: 'PLj2Ugc-vxcWEvomV4nRhXY9ESB3XRLFiw',
    aliases: ['Lupin the 3rd Part 2', 'Lupin III Part II', 'Lupin the Third Part II', 'Shin Lupin III']
  },
  {
    title: 'Lupin the 3rd Part 4',
    playlistId: 'PLj2Ugc-vxcWEcTEdWmnd7PLXc2VD4eouf',
    aliases: ['Lupin the 3rd Part 4', 'Lupin III Part IV', 'Lupin the Third Part IV']
  },
  {
    title: "Cat's Eye",
    playlistId: 'PLj2Ugc-vxcWF_In4zmEjqsGvlUreMBRfu',
    aliases: ["Cat's Eye", 'Cats Eye']
  },
  {
    title: 'Space Adventure Cobra',
    playlistId: 'PLj2Ugc-vxcWE-tx8wM6xB1fiO3XvnJA4d',
    aliases: ['Space Adventure Cobra', 'Space Cobra']
  },
  {
    title: 'Itazura na Kiss',
    playlistId: 'PLj2Ugc-vxcWHr0DQYzjo5BAAQ-DNVgLCx',
    aliases: ['ItaKiss', 'Itazura na Kiss']
  },
  {
    title: 'Actually, I am...',
    playlistId: 'PLj2Ugc-vxcWHe_Ltq7XbejGkX7POxG6hc',
    aliases: ['Actually, I am', 'Actually, I am...', 'Jitsu wa Watashi wa']
  },
  {
    title: 'Brave 10',
    playlistId: 'PLj2Ugc-vxcWHy7-l49eA6oIx3kaZelE4e',
    aliases: ['Brave 10']
  },
  {
    title: 'KenIchi - The Mightiest Disciple',
    playlistId: 'PLj2Ugc-vxcWH-qMU2BRfhQDjSuoSOoy46',
    aliases: [
      'KenIchi - The Mightiest Disciple',
      'Kenichi: The Mightiest Disciple',
      'Shijou Saikyou no Deshi Kenichi'
    ]
  },
  {
    title: 'Virtua Fighter',
    playlistId: 'PLj2Ugc-vxcWGhiXU49qGs839u1wkRUIFm',
    aliases: ['Virtua Fighter']
  },
  {
    title: 'Zinba',
    playlistId: 'PLj2Ugc-vxcWGoTLSp-LU8mhqdDEovzwfc',
    aliases: ['Zinba']
  },
  {
    title: 'Karate Master',
    playlistId: 'PLj2Ugc-vxcWHNQZ2gcFVf7PEZnUqLNjCx',
    aliases: ['Karate Master', 'Karate Baka Ichidai']
  },
  {
    title: 'Magic Knight Rayearth',
    playlistId: 'PLj2Ugc-vxcWEEtzS-9xtgcWLIgB2ZlswK',
    aliases: ['Magic Knight Rayearth', 'Mahou Kishi Rayearth']
  },
  {
    title: 'Saint Seiya: The Lost Canvas',
    playlistId: 'PLj2Ugc-vxcWGuN89n4sW2RaNSf4V1q1vL',
    aliases: ['Saint Seiya: The Lost Canvas', 'Saint Seiya - The Lost Canvas']
  },
  {
    title: 'Z/X: Ignition',
    playlistId: 'PLj2Ugc-vxcWEOlcV07A3679lIYuxmQhdr',
    aliases: ['Z/X Ignition', 'Z/X: Ignition']
  },
  {
    title: 'Monster Rancher Season 1',
    playlistId: 'PLj2Ugc-vxcWFBzvU-nuA19309XyDM8GdF',
    aliases: ['Monster Rancher Season 1', 'Monster Farm Season 1']
  },
  {
    title: 'Monster Rancher Season 2',
    playlistId: 'PLj2Ugc-vxcWGoNKi6GSSrbcPKnQ6Ecwms',
    aliases: ['Monster Rancher Season 2', 'Monster Farm Season 2']
  },
  {
    title: 'Monster Rancher Season 3',
    playlistId: 'PLj2Ugc-vxcWGuUFo22NYfhSGjBB57ffzA',
    aliases: ['Monster Rancher Season 3', 'Monster Farm Season 3']
  },
  {
    title: 'Cybersix',
    playlistId: 'PLj2Ugc-vxcWG40YiVkqJql0vge0qy_TGF',
    aliases: ['Cybersix', 'Cyber Six']
  },
  {
    title: 'New Tetsujin 28',
    playlistId: 'PLj2Ugc-vxcWGAvM7W1cmYdGgzHPJe3pOe',
    aliases: ['New Tetsujin 28', 'Tetsujin 28-gou (2004)', 'Tetsujin 28-go (2004)']
  },
  {
    title: 'God Mazinger',
    playlistId: 'PLj2Ugc-vxcWEzQIsVyXKaJawcVZt9DzpJ',
    aliases: ['God Mazinger', 'God Mazinger: The Movie']
  },
  {
    title: 'Knight Hunters Eternity',
    playlistId: 'PLj2Ugc-vxcWG5atQ_Hp_C1JjTuihmaHnI',
    aliases: ['Knight Hunters Eternity', 'Weiss Kreuz Gluhen', 'Weiß Kreuz Glühen']
  },
  {
    title: "Go Nagai's The Devil Lady",
    playlistId: 'PLj2Ugc-vxcWGA4L2_OOf8kbmVreOjAHph',
    aliases: ["Go Nagai's The Devil Lady", 'The Devil Lady', 'Devil Lady']
  },
  {
    title: 'Requiem from the Darkness',
    playlistId: 'PLj2Ugc-vxcWHUl4CJyaUBA6z3hqcCd9kv',
    aliases: ['Requiem from the Darkness', 'Kousetsu Hyaku Monogatari']
  },
  {
    title: 'Sherlock Hound',
    playlistId: 'PLj2Ugc-vxcWHS09WPvSgcqZGSZ5-9z1Qy',
    aliases: ['Sherlock Hound', 'Meitantei Holmes']
  },
  {
    title: 'Yowamushi Pedal',
    playlistId: 'PLj2Ugc-vxcWGbdBT4aNwgLUS2fNKgM-vZ',
    aliases: ['Yowamushi Pedal']
  },
  {
    title: 'Yowamushi Pedal Grande Road',
    playlistId: 'PLj2Ugc-vxcWHjtkWS4y08HQF2BU2GJqCB',
    aliases: ['Yowamushi Pedal Grande Road', 'Yowamushi Pedal: Grande Road']
  },
  {
    title: 'The Journey Home',
    playlistId: 'PLj2Ugc-vxcWHGl_b6OTb3jlgGgreyf7O5',
    aliases: ['The Journey Home', 'Space Bug']
  },
  {
    title: 'Anisava',
    playlistId: 'PLj2Ugc-vxcWFgnCkKXT1Dv4I7tsAN1asK',
    aliases: ['Anisava']
  }
];

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function findOfficialPlaylist(anime) {
  const titleValues = [
    anime?.title?.english,
    anime?.title?.romaji,
    anime?.title?.native,
    ...(Array.isArray(anime?.synonyms) ? anime.synonyms : [])
  ].map(normalizeTitle).filter(Boolean);

  return OFFICIAL_YOUTUBE_PLAYLISTS.find(source =>
    source.aliases.some(alias => titleValues.includes(normalizeTitle(alias)))
  ) || null;
}

function buildPlaylistLoadOptions(playlistId, episode = 1) {
  if (!/^[\w-]{10,}$/.test(String(playlistId || ''))) {
    throw new TypeError('A valid YouTube playlist id is required');
  }
  const episodeNumber = Number.parseInt(episode, 10);
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 1500) {
    throw new RangeError('Episode must be between 1 and 1500');
  }
  return {
    listType: 'playlist',
    list: playlistId,
    index: episodeNumber - 1
  };
}

module.exports = {
  TMS_CHANNEL_URL,
  OFFICIAL_YOUTUBE_PLAYLISTS,
  findOfficialPlaylist,
  buildPlaylistLoadOptions
};
