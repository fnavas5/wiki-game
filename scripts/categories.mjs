// The game's categories. Each category is a group of Wikidata occupations
// (P106): a person is a candidate for a category if they have at least one of
// them. Find more QIDs at https://www.wikidata.org
//
// Fields:
//   id, name     how the game and the data refer to it.
//   family       pop, sport, power, knowledge or people. The daily three
//                avoid two categories from the same family when they can.
//   occupations  Wikidata occupation QID -> its English label.
//   keywords     words in a person's Wikidata description that point here.
//                They decide the ONE main category of a person with several
//                careers (see build-people.mjs).
//   genres       (music only) words in a person's music genres that point here.
//   includes     (broad categories) narrower categories whose people are also
//                in this one: everyone in Pop singers is also in Musicians.
//   minSitelinks (optional) first cut: articles in at least this many
//                languages. Default MIN_SITELINKS in build-people.mjs (40).
//                Lower for categories famous mostly in English.
//   maxPeople    (optional) how many possible answers to keep, instead of
//                MAX_PER_CATEGORY (250). Movie stars keep more, so its pool
//                goes past the most famous stars and Movies can be a Medium
//                or Hard pick on some days.
//   guessPool    (optional) how many people can be TYPED as a guess in this
//                category. Mystery people still only come from the category's
//                normal (smaller, most popular) list; the rest are guess-only,
//                so players can search for anyone they think of. Anyone with
//                one of the category's occupations counts, whatever their main
//                category (Greta Gerwig is a director but also a film actor).
//
// The difficulty tier of each category is NOT set here: the build script
// works it out from how popular the people in it are.
export const CATEGORIES = [
  // ---- Pop culture ----------------------------------------------------------
  {
    id: "movies",
    name: "Movie stars",
    family: "pop",
    occupations: { Q33999: "actor", Q10800557: "film actor" },
    keywords: ["actor", "actress", "film star", "movie star"],
    minSitelinks: 25,
    maxPeople: 1900,
    guessPool: 3000,
  },
  {
    id: "tv",
    name: "TV and reality stars",
    family: "pop",
    minSitelinks: 20,
    guessPool: 1200,
    occupations: {
      Q10798782: "television actor",
      Q947873: "television presenter",
      Q44508716: "television personality",
      Q27658988: "reality television participant",
      Q18668527: "talk show host",
      Q22662561: "game show host",
      Q3499072: "chef",
    },
    keywords: [
      "television presenter", "presenter", "television host", "talk show host",
      "host", "media personality", "television personality", "reality television",
      "reality", "chef", "broadcaster", "television actor", "television actress",
      "tv personality", "television journalist", "radio personality", "news anchor",
      "illusionist", "magician", "puppeteer", "stunt performer",
    ],
  },
  {
    id: "musicians",
    name: "Musicians (all)",
    family: "pop",
    includes: ["pop", "rap", "rock"],
    minSitelinks: 20,
    maxPeople: 600,
    guessPool: 2000,
    occupations: {
      Q639669: "musician",
      Q15981151: "jazz musician",
      Q130857: "disc jockey",
      Q183945: "record producer",
    },
    keywords: [
      "musician", "jazz", "trumpeter", "saxophonist", "dj", "disc jockey", "record producer", "reggae",
      "music producer", "operatic", "tenor", "soprano", "baritone", "keyboardist", "sitar",
    ],
  },
  {
    id: "pop",
    name: "Pop singers",
    family: "pop",
    minSitelinks: 20,
    maxPeople: 450,
    guessPool: 1500,
    occupations: {
      Q177220: "singer",
      Q488205: "singer-songwriter",
      Q60723829: "pop singer",
      Q66763708: "country singer",
    },
    keywords: ["singer", "singer-songwriter", "pop", "r&b", "country", "k-pop", "latin", "songwriter", "vocalist"],
    genres: ["pop", "r&b", "rhythm and blues", "soul", "country", "latin", "reggaeton", "k-pop", "disco", "dance", "teen"],
  },
  {
    id: "rap",
    name: "Rappers",
    family: "pop",
    minSitelinks: 20,
    maxPeople: 180,
    guessPool: 500,
    occupations: { Q2252262: "rapper" },
    keywords: ["rapper", "hip hop", "hip-hop", "mc"],
    genres: ["hip hop", "hip-hop", "rap", "trap", "drill", "grime"],
  },
  {
    id: "rock",
    name: "Rock and band musicians",
    family: "pop",
    minSitelinks: 20,
    maxPeople: 300,
    guessPool: 1000,
    occupations: {
      Q855091: "guitarist",
      Q386854: "drummer",
      Q584301: "bassist",
      Q12374149: "rock musician",
    },
    keywords: ["rock", "guitarist", "drummer", "bassist", "band", "frontman", "metal", "punk"],
    genres: ["rock", "metal", "punk", "grunge", "new wave", "britpop", "indie"],
  },
  {
    id: "comedy",
    name: "Comedians",
    family: "pop",
    minSitelinks: 20,
    maxPeople: 250,
    guessPool: 700,
    occupations: { Q245068: "comedian", Q18545066: "stand-up comedian" },
    keywords: ["comedian", "comic", "stand-up", "comedienne", "entertainer", "humorist"],
  },
  {
    id: "internet",
    name: "Internet stars",
    family: "pop",
    minSitelinks: 10,
    guessPool: 400,
    occupations: {
      Q17125263: "YouTuber",
      Q57414145: "online streamer",
      Q15077007: "podcaster",
      Q2906862: "influencer",
    },
    keywords: ["youtuber", "streamer", "influencer", "podcaster", "internet personality", "content creator", "twitch",
      "commentator", "pundit", "internet celebrity"],
  },
  {
    id: "directors",
    name: "Film directors",
    family: "pop",
    minSitelinks: 20,
    maxPeople: 300,
    guessPool: 1000,
    occupations: { Q2526255: "film director" },
    keywords: ["director", "filmmaker"],
  },
  // ---- Sport ------------------------------------------------------------------
  {
    id: "sports",
    name: "Sports (all)",
    family: "sport",
    includes: ["football", "us-sports"],
    minSitelinks: 15,
    maxPeople: 600,
    guessPool: 2000,
    occupations: {
      Q10833314: "tennis player",
      Q378622: "racing driver",
      Q10841764: "Formula One driver",
      Q11338576: "boxer",
      Q11303721: "golfer",
      Q11513337: "athletics competitor",
      Q10843402: "swimmer",
      Q11607585: "mixed martial arts fighter",
      Q2309784: "sport cyclist",
      Q13474373: "professional wrestler",
      Q12299841: "cricketer",
      Q16947675: "gymnast",
      Q13219587: "figure skater",
      Q10873124: "chess player",
    },
    keywords: [
      "tennis", "racing driver", "driver", "formula one", "boxer", "golfer", "sprinter",
      "athlete", "runner", "swimmer", "cyclist", "wrestler", "fighter", "cricketer",
      "gymnast", "skater", "chess", "olympic", "skier", "martial-artist", "kickboxer",
      "cricket", "athletics", "vaulter", "javelin", "thrower", "jumper", "decathlete", "hurdler",
      "bodybuilder", "diver", "racer", "motorcycle", "boxing", "wrestling", "skydiver",
      "snooker", "darts", "jockey", "weightlifter", "fencer", "surfer", "sports executive",
    ],
  },
  {
    id: "football",
    name: "Footballers",
    family: "sport",
    minSitelinks: 20,
    maxPeople: 600,
    guessPool: 2000,
    occupations: {
      Q937857: "association football player",
      Q628099: "association football coach",
    },
    keywords: [
      "footballer", "association football", "football manager", "soccer", "football player", "football coach",
      "football pundit", "football administrator", "goalkeeper",
    ],
  },
  {
    id: "us-sports",
    name: "US sports stars",
    family: "sport",
    minSitelinks: 15,
    maxPeople: 450,
    guessPool: 1500,
    occupations: {
      Q3665646: "basketball player",
      Q19204627: "American football player",
      Q10871364: "baseball player",
      Q11774891: "ice hockey player",
    },
    keywords: ["basketball", "american football", "quarterback", "baseball", "pitcher", "ice hockey", "nfl", "nba", "wnba", "mlb", "nhl"],
  },
  // ---- Power ------------------------------------------------------------------
  // (New ids, not the old "leaders", "music" and "science": the old categories
// stay in the data as retired ones, so days already scheduled keep their
// meaning.)
// World leaders and Rulers of history share politicians: build-people.mjs
  // sends anyone born before 1870 or dead before 1945 to Rulers of history,
  // and monarchs of any era too.
  {
    id: "world-leaders",
    name: "World leaders",
    family: "power",
    occupations: {
      Q82955: "politician",
      Q372436: "statesperson",
      Q193391: "diplomat",
    },
    keywords: [
      "politician", "president", "prime minister", "foreign minister", "minister of", "chancellor",
      "statesman", "stateswoman", "senator", "governor", "diplomat", "premier", "leader",
      "secretary-general", "secretary of", "mayor", "chairman", "revolutionary", "head of state",
      "speaker of", "member of parliament", "congressman", "congresswoman", "representative",
    ],
  },
  {
    id: "rulers",
    name: "Rulers of history",
    family: "power",
    occupations: {
      Q116: "monarch",
      Q1097498: "ruler",
      Q37110: "pharaoh",
      Q1402561: "military leader",
      Q189290: "military officer",
    },
    keywords: [
      "king", "queen", "emperor", "empress", "monarch", "pharaoh", "sultan", "tsar", "czar",
      "ruler", "shah", "caliph", "dynasty", "general", "dictator", "conqueror", "khan",
      "field marshal", "marshal", "admiral", "military commander", "cavalry commander", "naval commander",
      "warlord", "samurai", "military officer",
    ],
  },
  {
    id: "business",
    name: "Business and tech",
    family: "power",
    occupations: {
      Q131524: "entrepreneur",
      Q43845: "businessperson",
      Q911554: "business magnate",
      Q2961975: "business executive",
      Q484876: "chief executive officer",
      Q557880: "investor",
    },
    keywords: [
      "business", "businessman", "businesswoman", "entrepreneur", "magnate", "investor",
      "co-founder", "executive", "ceo", "billionaire", "industrialist", "tycoon",
      "financier", "banker", "mogul", "publisher", "real estate developer", "philanthropist",
      "promoter", "impresario", "media proprietor",
    ],
  },
  // ---- Knowledge --------------------------------------------------------------
  {
    id: "scientists",
    name: "Scientists and inventors",
    family: "knowledge",
    occupations: {
      Q169470: "physicist",
      Q593644: "chemist",
      Q170790: "mathematician",
      Q205375: "inventor",
      Q864503: "biologist",
      Q11063: "astronomer",
      Q39631: "physician",
      Q82594: "computer scientist",
      Q752129: "astrophysicist",
    },
    keywords: [
      "physicist", "chemist", "mathematician", "scientist", "inventor", "biologist",
      "astronomer", "physician", "engineer", "naturalist", "psychologist", "geneticist",
      "astrophysicist", "cosmologist", "neurologist", "physiologist",
      "primatologist", "anthropologist", "statistician", "researcher",
      "game designer", "nursing",
    ],
  },
  {
    id: "writers",
    name: "Writers and poets",
    family: "knowledge",
    occupations: {
      Q36180: "writer",
      Q49757: "poet",
      Q6625963: "novelist",
      Q214917: "playwright",
    },
    keywords: ["writer", "novelist", "poet", "author", "playwright", "essayist", "dramatist"],
  },
  {
    id: "artists",
    name: "Artists and composers",
    family: "knowledge",
    occupations: {
      Q1028181: "painter",
      Q1281618: "sculptor",
      Q42973: "architect",
      Q36834: "composer",
    },
    keywords: [
      "painter", "sculptor", "artist", "architect", "composer", "printmaker",
      "fashion designer", "couturier", "cartoonist", "muralist", "surrealist", "illustrator",
      "conductor", "classical pianist", "violinist", "cellist", "ballet dancer",
    ],
  },
  {
    id: "thinkers",
    name: "Philosophers and thinkers",
    family: "knowledge",
    occupations: {
      Q4964182: "philosopher",
      Q188094: "economist",
      Q1234713: "theologian",
    },
    keywords: [
      "philosopher", "economist", "theologian", "thinker", "theorist", "sociologist", "linguist",
      "reformer", "psychiatrist", "evangelist", "occultist", "esotericist", "mystic", "seer", "astrologer", "behaviorist",
      "psychoanalyst", "imam", "guru", "yogi", "cleric",
    ],
  },
  {
    id: "explorers",
    name: "Explorers and astronauts",
    family: "knowledge",
    occupations: {
      Q11900058: "explorer",
      Q11631: "astronaut",
      Q9149093: "mountaineer",
    },
    keywords: [
      "explorer", "astronaut", "cosmonaut", "navigator", "mountaineer", "aviator", "aviatrix",
      "pioneer", "frontiersman", "conquistador", "privateer", "climber",
    ],
  },
  // ---- Catch-all --------------------------------------------------------------
  // Famous people whose fame doesn't come from a job: first ladies, royals who
  // never reigned, activists, famous criminals.
  {
    id: "figures",
    name: "Figures in history",
    family: "people",
    occupations: {
      Q512314: "socialite",
      Q5784340: "consort",
      Q2478141: "aristocrat",
      Q11573099: "royalty",
      Q15253558: "activist",
      Q2159907: "criminal",
      Q484188: "serial killer",
      Q931260: "murderer",
      Q4610556: "model",
      Q211236: "celebrity",
    },
    keywords: [
      "first lady", "wife", "consort", "princess", "prince", "duchess", "duke", "activist",
      "socialite", "diarist", "murderer", "criminal", "killer", "model", "heir", "heiress",
      "royal", "gangster", "outlaw", "terrorist", "victim", "pope", "cardinal", "archbishop",
      "bishop", "saint", "nun", "missionary", "preacher", "militant", "con-artist", "photographer",
    ],
  },
];

// People whose main category the rules get wrong: Wikidata ID -> category id.
// "none" leaves someone out of every category (religious founders, whose
// facts are disputed and who some players would find it offensive to guess).
export const CATEGORY_FIXES = {
  // Descriptions with typos or vandalism that miss every category's words
  // (they fell through to Figures in history). See issue on the catch-all.
  Q130531: "artists", // Hieronymus Bosch ("painters in art")
  Q167828: "football", // Lev Yashin ("Player for U.S.S.R")
  Q207431: "football", // Louis van Gaal ("footbal player")
  Q323076: "directors", // Shawn Levy ("fimmaker")
  Q187447: "figures", // Pablo Escobar (a drug lord, not a world leader)
  Q40224: "scientists", // Carl Benz ("engine designer and manufacturer")
  Q317521: "business", // Elon Musk (Wikidata also lists politician)
  Q5284: "business", // Bill Gates
  Q312556: "business", // Jeff Bezos
  Q36215: "business", // Mark Zuckerberg
  Q19837: "business", // Steve Jobs
  Q5816: "world-leaders", // Mao Zedong
  Q9682: "rulers", // Elizabeth II
  Q43274: "rulers", // Charles III
  Q39444: "football", // Ronaldinho (his description has a typo)
  Q8027: "figures", // Martin Luther King Jr.
  Q762: "artists", // Leonardo da Vinci (a "polymath")
  Q307: "scientists", // Galileo Galilei (a "polymath")
  Q2042: "world-leaders", // Charles de Gaulle (a general, but known as president)
  Q302: "none", // Jesus
  Q9458: "none", // Muhammad
  Q9441: "none", // Gautama Buddha
  Q9077: "none", // Moses
};
